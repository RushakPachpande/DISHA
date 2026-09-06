import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ClipboardList,
  Download,
  FilterX,
  Layers,
  Presentation,
  Search,
  Trophy,
  Users,
} from 'lucide-react';
import { AdminPagination } from '@/components/admin-pagination';
import { KpiCard } from '@/components/kpi-card';
import { PageHeader } from '@/components/page-header';
import { PageShell } from '@/components/page-shell';
import { RankHighlights } from '@/components/rank-highlights';
import { SortableHead } from '@/components/sortable-head';
import { TableSortSelect } from '@/components/table-sort-select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { openLeaderboardDisplayWindow } from '@/lib/leaderboard-display-window';
import { groupHighlight, individualHighlight, pickHighlights } from '@/lib/leaderboard-highlights';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { programFilterQueryKey } from '@/lib/program-filter-utils';
import { cn } from '@/lib/utils';
import { useTableSort } from '@/hooks/use-table-sort';
import { sortRecords } from '@/lib/sort-records';
import { isSocketConnected } from '@/lib/socket';

type Kind = 'individual' | 'group';
type Period = 'daily' | 'overall';
type LbSortKey =
  | 'rank'
  | 'name'
  | 'group'
  | 'specialization'
  | 'members'
  | 'attempted'
  | 'total'
  | 'score'
  | 'percentage';

const INDIVIDUAL_SORT_OPTIONS: { value: LbSortKey; label: string }[] = [
  { value: 'rank', label: 'Rank' },
  { value: 'name', label: 'Student' },
  { value: 'group', label: 'Group' },
  { value: 'specialization', label: 'Specialization' },
  { value: 'attempted', label: 'Attempted' },
  { value: 'total', label: 'Total' },
  { value: 'score', label: 'Score' },
  { value: 'percentage', label: 'Percentage' },
];
const GROUP_SORT_OPTIONS: { value: LbSortKey; label: string }[] = [
  { value: 'rank', label: 'Rank' },
  { value: 'name', label: 'Group' },
  { value: 'members', label: 'Members' },
  { value: 'total', label: 'Total' },
  { value: 'score', label: 'Score' },
  { value: 'percentage', label: 'Percentage' },
];

type IndividualRow = {
  studentId: string;
  fullName: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  specializationId: string | null;
  specializationName: string | null;
  score: number;
  total?: number;
  percentage?: number | null;
  quizPoints?: number;
  activityPoints?: number;
  attempted: boolean;
  status?: string;
  quizzesAttempted?: number;
  quizCount?: number | null;
  courseId?: string;
  rank: number;
};

type QuizOption = { id: string; name: string; scheduledDate: string; status: string };

type GroupRow = {
  groupId: string;
  groupName: string;
  memberCount: number;
  attemptedCount?: number;
  attempted?: boolean;
  score: number;
  total?: number;
  percentage?: number | null;
  quizPoints?: number;
  memberPoints?: number;
  activityPoints?: number;
  rank: number;
};

type Board = {
  pending: boolean;
  reason?: string;
  quizId?: string;
  quizName?: string;
  updatedAt?: string | null;
  releasedAt?: string | null;
  quizCount?: number | null;
  rows: IndividualRow[] | GroupRow[];
};

type BreakdownTarget =
  { kind: 'individual'; id: string; name: string } | { kind: 'group'; id: string; name: string };

type StudentHistory = {
  student?: { fullName: string; email: string };
  summary: {
    quizPoints: number;
    activityPoints: number;
    reflectionPoints?: number;
    total: number;
  };
  attempts: {
    id: string;
    quizName: string;
    scheduledDate: string;
    status: string;
    score: number | null;
    maxScore: number;
  }[];
  activities: {
    id: string;
    name: string;
    marks: number;
    maxMarks: number;
    activityDate: string;
  }[];
  groupActivities: {
    id: string;
    name: string;
    marks: number;
    maxMarks: number;
    activityDate: string;
    groupName: string;
  }[];
  reflections?: {
    id: string;
    title: string;
    points: number;
    maxPoints: number;
    scheduledDate: string;
    status: string;
  }[];
};

type GroupHistory = {
  group: { name: string; code: string };
  summary: {
    quizPoints: number;
    activityPoints: number;
    reflectionPoints?: number;
    memberPoints: number;
    total: number;
  };
  members: {
    studentId: string;
    fullName: string;
    email: string;
    quizPoints: number;
    activityPoints: number;
    reflectionPoints?: number;
    total: number;
  }[];
  attempts: (StudentHistory['attempts'][number] & { studentId: string; studentName: string })[];
  activities: (StudentHistory['activities'][number] & { studentId: string; studentName: string })[];
  reflections?: (NonNullable<StudentHistory['reflections']>[number] & {
    studentId: string;
    studentName: string;
  })[];
  groupActivities: StudentHistory['groupActivities'];
};

function byDateAsc(a: string, b: string) {
  return a.localeCompare(b);
}

const UNASSIGNED = '__unassigned__';

function isForbidden(err: unknown) {
  return err instanceof ApiError && err.status === 403;
}

function rankChipClass(rank: number) {
  if (rank === 1) return 'bg-medal-gold text-medal-gold-foreground';
  if (rank === 2) return 'bg-medal-silver text-medal-silver-foreground';
  if (rank === 3) return 'bg-medal-bronze text-medal-bronze-foreground';
  return 'bg-muted text-muted-foreground';
}

function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        'flex size-7 items-center justify-center rounded-full text-xs font-bold',
        rankChipClass(rank),
      )}
    >
      {rank}
    </span>
  );
}

function scoreLabel(score: number | null, maxScore: number) {
  return score == null ? 'Hidden' : `${score} / ${maxScore}`;
}

function ScoreBreakdownDialog({
  target,
  onOpenChange,
}: {
  target: BreakdownTarget | null;
  onOpenChange: (open: boolean) => void;
}) {
  const studentHistory = useQuery({
    queryKey: ['admin-student-history', target?.kind === 'individual' ? target.id : null],
    queryFn: () => api<StudentHistory>(`/api/students/${target!.id}/history`),
    enabled: target?.kind === 'individual',
  });
  const groupHistory = useQuery({
    queryKey: ['admin-group-history', target?.kind === 'group' ? target.id : null],
    queryFn: () => api<GroupHistory>(`/api/groups/${target!.id}/history`),
    enabled: target?.kind === 'group',
  });

  const pending = target?.kind === 'individual' ? studentHistory.isPending : groupHistory.isPending;
  const error = target?.kind === 'individual' ? studentHistory.isError : groupHistory.isError;
  const student = studentHistory.data;
  const group = groupHistory.data;
  const memberActivityPoints =
    group?.members.reduce((sum, member) => sum + member.activityPoints, 0) ?? 0;
  const studentActivities = student
    ? [
        ...student.activities.map((entry) => ({ ...entry, type: 'Individual' as const })),
        ...student.groupActivities.map((entry) => ({ ...entry, type: 'Group' as const })),
      ].sort((a, b) => byDateAsc(a.activityDate, b.activityDate))
    : [];
  const groupActivities = group
    ? [
        ...group.activities.map((entry) => ({
          ...entry,
          type: 'Individual' as const,
          studentName: entry.studentName,
        })),
        ...group.groupActivities.map((entry) => ({
          ...entry,
          type: 'Group' as const,
          studentName: '—',
        })),
      ].sort((a, b) => byDateAsc(a.activityDate, b.activityDate))
    : [];

  return (
    <Dialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {target ? `${target.name} — score breakdown` : 'Score breakdown'}
          </DialogTitle>
          <DialogDescription>
            Quiz, activity, and reflection points that explain this leaderboard total. Sections are
            ordered by date.
          </DialogDescription>
        </DialogHeader>
        {pending ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertDescription>Could not load the score breakdown.</AlertDescription>
          </Alert>
        ) : student && target?.kind === 'individual' ? (
          <div className="flex flex-col gap-5">
            <section>
              <h3 className="mb-2 font-semibold">Quiz scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Quiz</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {student.attempts.length ? (
                      student.attempts.map((attempt) => (
                        <TableRow key={attempt.id}>
                          <TableCell align="start" wrap className="font-medium">
                            {attempt.quizName}
                          </TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(attempt.scheduledDate)}
                          </TableCell>
                          <TableCell className="capitalize">
                            {attempt.status.replace('_', ' ')}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {scoreLabel(attempt.score, attempt.maxScore)}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">
                          No quiz attempts yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={3}>
                        Quiz points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {student.summary.quizPoints}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Activity scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Activity</TableHead>
                      <TableHead align="start">Type</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {studentActivities.length ? (
                      studentActivities.map((entry) => (
                        <TableRow key={`${entry.type}-${entry.id}`}>
                          <TableCell align="start" wrap className="font-medium">
                            {entry.name}
                          </TableCell>
                          <TableCell align="start">{entry.type}</TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(entry.activityDate)}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {entry.marks} / {entry.maxMarks}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">
                          No activity scores yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={3}>
                        Leaderboard activity points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {student.summary.activityPoints}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Reflection scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Reflection</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(student.reflections ?? []).length ? (
                      (student.reflections ?? []).map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell align="start" wrap className="font-medium">
                            {entry.title}
                          </TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(entry.scheduledDate)}
                          </TableCell>
                          <TableCell className="capitalize">
                            {entry.status.replace('_', ' ')}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {entry.points} / {entry.maxPoints}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">
                          No reflection scores yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={3}>
                        Reflection points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {student.summary.reflectionPoints ?? 0}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell align="start" colSpan={3} className="font-bold">
                        Combined total
                      </TableCell>
                      <TableCell align="end" className="font-bold tabular-nums">
                        {student.summary.total}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
          </div>
        ) : group && target?.kind === 'group' ? (
          <div className="flex flex-col gap-5">
            <section>
              <h3 className="mb-2 font-semibold">Quiz scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Quiz</TableHead>
                      <TableHead align="start">Student</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {group.attempts.length ? (
                      group.attempts.map((attempt) => (
                        <TableRow key={attempt.id}>
                          <TableCell align="start" wrap className="font-medium">
                            {attempt.quizName}
                          </TableCell>
                          <TableCell align="start" wrap>
                            {attempt.studentName}
                          </TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(attempt.scheduledDate)}
                          </TableCell>
                          <TableCell className="capitalize">
                            {attempt.status.replace('_', ' ')}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {scoreLabel(attempt.score, attempt.maxScore)}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          No quiz attempts yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={4}>
                        Quiz points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {group.summary.quizPoints}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Activity scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Activity</TableHead>
                      <TableHead align="start">Type</TableHead>
                      <TableHead align="start">Student</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groupActivities.length ? (
                      groupActivities.map((entry) => (
                        <TableRow key={`${entry.type}-${entry.id}`}>
                          <TableCell align="start" wrap className="font-medium">
                            {entry.name}
                          </TableCell>
                          <TableCell align="start">{entry.type}</TableCell>
                          <TableCell align="start" wrap>
                            {entry.studentName}
                          </TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(entry.activityDate)}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {entry.marks} / {entry.maxMarks}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          No activity scores yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={4}>
                        Member activity points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {memberActivityPoints}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell align="start" colSpan={4}>
                        Group activity points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {group.summary.activityPoints}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Reflection scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start">Reflection</TableHead>
                      <TableHead align="start">Student</TableHead>
                      <TableHead align="start">Date</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead align="end">Score</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(group.reflections ?? []).length ? (
                      (group.reflections ?? []).map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell align="start" wrap className="font-medium">
                            {entry.title}
                          </TableCell>
                          <TableCell align="start" wrap>
                            {entry.studentName}
                          </TableCell>
                          <TableCell align="start">
                            {formatDisplayDate(entry.scheduledDate)}
                          </TableCell>
                          <TableCell className="capitalize">
                            {entry.status.replace('_', ' ')}
                          </TableCell>
                          <TableCell align="end" className="tabular-nums">
                            {entry.points} / {entry.maxPoints}
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          No reflection scores yet.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell align="start" colSpan={4}>
                        Reflection points
                      </TableCell>
                      <TableCell align="end" className="tabular-nums">
                        {group.summary.reflectionPoints ?? 0}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell align="start" colSpan={4} className="font-bold">
                        Combined total
                      </TableCell>
                      <TableCell align="end" className="font-bold tabular-nums">
                        {group.summary.total}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function pendingCopy(reason?: string) {
  if (reason === 'no_quiz') return 'No quiz is scheduled yet.';
  return 'Leaderboard is not available.';
}

function breakdownRowProps(open: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: open,
    onKeyDown: (event: { key: string; preventDefault: () => void }) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    },
  };
}

export function LeaderboardsPage() {
  const { filter, filterReady } = useProgramFilter();
  const filterKey = programFilterQueryKey(filter);
  const [kind, setKind] = useState<Kind>('individual');
  const [period, setPeriod] = useState<Period>('overall');
  const [selectedQuizId, setSelectedQuizId] = useState<string>('auto');
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [specFilter, setSpecFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [target, setTarget] = useState<BreakdownTarget | null>(null);
  const { sortBy, sortDir, onSort, setSort } = useTableSort<LbSortKey>();

  const dailyPath =
    kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overallPath =
    kind === 'individual'
      ? '/api/leaderboards/overall/individual'
      : '/api/leaderboards/overall/group';

  const quizzes = useQuery({
    queryKey: ['admin-quizzes-list', filterKey],
    queryFn: () => {
      const params = new URLSearchParams();
      if (filter?.collegeIds.length && filter.courseIds.length) {
        params.set('collegeIds', filter.collegeIds.join(','));
        params.set('courseIds', filter.courseIds.join(','));
      }
      const qs = params.toString();
      return api<{ quizzes: QuizOption[] }>(`/api/quizzes${qs ? `?${qs}` : ''}`);
    },
    enabled: filterReady,
  });

  const dailyQuery = selectedQuizId === 'auto' ? '?quizId=all' : `?quizId=${selectedQuizId}`;
  const daily = useQuery({
    queryKey: ['admin-lb', 'daily', kind, selectedQuizId, filterKey],
    queryFn: () => api<Board>(`${dailyPath}${dailyQuery}`, { skipGlobalLoading: true }),
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: () => (isSocketConnected() ? 60_000 : 15_000),
    enabled: filterReady,
  });
  const overall = useQuery({
    queryKey: ['admin-lb', 'overall', kind, filterKey],
    queryFn: () => api<Board>(overallPath, { skipGlobalLoading: true }),
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: () => (isSocketConnected() ? 60_000 : 15_000),
    enabled: filterReady,
  });

  const overallVisible = !isForbidden(overall.error);

  useEffect(() => {
    if (!overallVisible && period === 'overall') setPeriod('daily');
  }, [overallVisible, period]);

  useEffect(() => {
    setPage(1);
  }, [kind, period, search, groupFilter, specFilter, pageSize, sortBy, sortDir]);

  useEffect(() => {
    setSearch('');
    setGroupFilter('all');
    setSpecFilter('all');
    setSort('');
    setTarget(null);
  }, [kind, period, setSort]);

  const boardQuery = period === 'daily' ? daily : overall;
  const board = boardQuery.data;
  const rows = useMemo(() => board?.rows ?? [], [board?.rows]);

  const groupNames = useMemo(() => {
    if (kind !== 'individual') return [];
    const set = new Set(
      (rows as IndividualRow[]).map((r) => r.groupName).filter((n): n is string => Boolean(n)),
    );
    return [...set].sort();
  }, [kind, rows]);

  const specNames = useMemo(() => {
    if (kind !== 'individual') return [];
    const set = new Set(
      (rows as IndividualRow[])
        .map((r) => r.specializationName)
        .filter((n): n is string => Boolean(n)),
    );
    return [...set].sort();
  }, [kind, rows]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (kind === 'group') {
      return (rows as GroupRow[]).filter((r) => {
        if (!term) return true;
        return r.groupName.toLowerCase().includes(term);
      });
    }
    return (rows as IndividualRow[]).filter((r) => {
      if (groupFilter === UNASSIGNED && r.groupName) return false;
      if (groupFilter !== 'all' && groupFilter !== UNASSIGNED && r.groupName !== groupFilter)
        return false;
      if (specFilter === UNASSIGNED && r.specializationName) return false;
      if (specFilter !== 'all' && specFilter !== UNASSIGNED && r.specializationName !== specFilter)
        return false;
      if (!term) return true;
      return `${r.fullName} ${r.email} ${r.groupName ?? ''} ${r.specializationName ?? ''}`
        .toLowerCase()
        .includes(term);
    });
  }, [rows, kind, search, groupFilter, specFilter]);

  const sorted = useMemo(() => {
    if (!sortBy) return filtered;
    if (kind === 'individual') {
      return sortRecords(filtered as IndividualRow[], sortBy, sortDir, {
        rank: (r) => r.rank,
        name: (r) => r.fullName,
        group: (r) => r.groupName,
        specialization: (r) => r.specializationName,
        attempted: (r) => (period === 'daily' ? Number(r.attempted) : (r.quizzesAttempted ?? 0)),
        total: (r) => r.total ?? 0,
        score: (r) => r.score,
        percentage: (r) => r.percentage,
      });
    }
    return sortRecords(filtered as GroupRow[], sortBy, sortDir, {
      rank: (r) => r.rank,
      name: (r) => r.groupName,
      members: (r) => r.memberCount,
      total: (r) => r.total ?? 0,
      score: (r) => r.score,
      percentage: (r) => r.percentage,
    });
  }, [filtered, kind, period, sortBy, sortDir]);

  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);

  const attemptedIndividuals =
    kind === 'individual' ? (filtered as IndividualRow[]).filter((r) => r.attempted) : [];
  const attemptedGroups =
    kind === 'group' ? (filtered as GroupRow[]).filter((r) => r.attempted) : [];
  const avgIndividual =
    attemptedIndividuals.length > 0
      ? Math.round(
          (attemptedIndividuals.reduce((sum, r) => sum + r.score, 0) /
            attemptedIndividuals.length) *
            10,
        ) / 10
      : null;
  const avgGroup =
    attemptedGroups.length > 0
      ? Math.round(
          (attemptedGroups.reduce((sum, r) => sum + r.score, 0) / attemptedGroups.length) * 10,
        ) / 10
      : null;
  const topIndividual = attemptedIndividuals.slice().sort((a, b) => a.rank - b.rank)[0];
  const topGroup = attemptedGroups.slice().sort((a, b) => a.rank - b.rank)[0];
  const totalPoints = filtered.reduce((sum, r) => sum + r.score, 0);
  const periodHint =
    period === 'daily'
      ? selectedQuizId === 'auto'
        ? 'All quizzes today'
        : (board?.quizName ?? 'Today’s quiz')
      : board?.quizCount == null
        ? 'Per-course quizzes'
        : `${board.quizCount} quizzes`;

  const highlights = useMemo(() => {
    if (kind === 'individual') {
      return pickHighlights(filtered as IndividualRow[], individualHighlight);
    }
    return pickHighlights(filtered as GroupRow[], groupHighlight);
  }, [kind, filtered]);

  async function download(format: 'xlsx' | 'csv') {
    const type =
      kind === 'individual'
        ? period === 'daily'
          ? 'daily-individual'
          : 'overall-individual'
        : period === 'daily'
          ? 'daily-group'
          : 'overall-group';
    const qs = new URLSearchParams({ type, format });
    if (period === 'daily') qs.set('quizId', selectedQuizId === 'auto' ? 'all' : selectedQuizId);
    const blob = await api<Blob>(`/api/reports/export?${qs.toString()}`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${type}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const canExport = period === 'overall' || period === 'daily';

  return (
    <PageShell>
      <PageHeader
        title="Leaderboards"
        description="View and analyze performance rankings. Overall boards separate quiz and activity points."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                openLeaderboardDisplayWindow({
                  kind,
                  period,
                  quizId:
                    period === 'daily'
                      ? selectedQuizId === 'auto'
                        ? 'all'
                        : selectedQuizId
                      : undefined,
                })
              }
            >
              <Presentation className="size-4" />
              Present on projector
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!canExport}
              onClick={() => void download('xlsx')}
            >
              <Download className="size-4" />
              Excel
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!canExport}
              onClick={() => void download('csv')}
            >
              <Download className="size-4" />
              CSV
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={kind}
          onValueChange={(v) => setKind(v as Kind)}
          className="w-full min-w-0 sm:flex-1"
        >
          <TabsList>
            <TabsTrigger value="individual">Individual</TabsTrigger>
            <TabsTrigger value="group">Group</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-1 sm:flex-row">
          <Select
            value={period === 'overall' ? 'auto' : selectedQuizId}
            onValueChange={(value) => {
              setSelectedQuizId(value);
              setPeriod(value === 'auto' ? 'overall' : 'daily');
            }}
          >
            <SelectTrigger className="w-full sm:w-56">
              <SelectValue placeholder="Quiz" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="auto">All quizzes</SelectItem>
                {(quizzes.data?.quizzes ?? []).map((q) => (
                  <SelectItem key={q.id} value={q.id}>
                    {q.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            value={period}
            onValueChange={(value) => {
              const next = value as Period;
              setPeriod(next);
              if (next === 'overall') setSelectedQuizId('auto');
            }}
          >
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="daily">Daily</SelectItem>
                {overallVisible ? <SelectItem value="overall">Overall</SelectItem> : null}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>

      {boardQuery.isPending ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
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
      ) : (
        <>
          {board?.pending ? (
            <Alert variant="warning">
              <AlertDescription>{pendingCopy(board.reason)}</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {kind === 'individual' ? (
              <>
                <KpiCard
                  label={period === 'daily' ? 'On board' : 'Total participants'}
                  value={filtered.length}
                  hint={period === 'daily' ? 'Started or finished' : 'Active students'}
                  icon={Users}
                  tone="bg-primary/10 text-primary"
                />
                <KpiCard
                  label="Attempted"
                  value={attemptedIndividuals.length}
                  hint={periodHint}
                  icon={ClipboardList}
                  tone="bg-primary/10 text-primary"
                />
                <KpiCard
                  label="Average score"
                  value={avgIndividual ?? '—'}
                  hint="Among attempted"
                  icon={Trophy}
                  tone="bg-secondary text-secondary-foreground"
                />
                <KpiCard
                  label="Highest score"
                  value={topIndividual?.score ?? '—'}
                  hint={topIndividual?.fullName}
                  icon={Trophy}
                  tone="bg-warning-muted text-warning-muted-foreground"
                />
                <KpiCard
                  label="Total points"
                  value={totalPoints}
                  hint="All students"
                  icon={Layers}
                  tone="bg-brand-green/15 text-brand-green"
                />
              </>
            ) : (
              <>
                <KpiCard
                  label="Groups"
                  value={filtered.length}
                  hint="Active groups"
                  icon={Layers}
                  tone="bg-primary/10 text-primary"
                />
                <KpiCard
                  label="With attempts"
                  value={attemptedGroups.length}
                  hint={periodHint}
                  icon={ClipboardList}
                  tone="bg-primary/10 text-primary"
                />
                <KpiCard
                  label="Average score"
                  value={avgGroup ?? '—'}
                  hint="Among groups with attempts"
                  icon={Trophy}
                  tone="bg-secondary text-secondary-foreground"
                />
                <KpiCard
                  label="Highest score"
                  value={topGroup?.score ?? '—'}
                  hint={topGroup?.groupName}
                  icon={Trophy}
                  tone="bg-warning-muted text-warning-muted-foreground"
                />
                <KpiCard
                  label="Total points"
                  value={totalPoints}
                  hint="All groups"
                  icon={Users}
                  tone="bg-brand-green/15 text-brand-green"
                />
              </>
            )}
          </div>

          {!board?.pending ? (
            <RankHighlights
              kind={kind}
              top={highlights.top}
              bottom={highlights.bottom}
              size="admin"
              emptyLabel={
                period === 'daily'
                  ? selectedQuizId === 'auto'
                    ? 'No attempts yet for today’s quizzes.'
                    : 'No attempts yet for this quiz.'
                  : 'No rankings yet.'
              }
            />
          ) : null}

          <Card>
            <CardContent className="flex flex-col gap-3 pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="w-full pl-9"
                    placeholder={
                      kind === 'individual'
                        ? 'Search student by name or email…'
                        : 'Search group by name…'
                    }
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                {kind === 'individual' ? (
                  <>
                    <Select value={groupFilter} onValueChange={setGroupFilter}>
                      <SelectTrigger className="w-full shrink-0 sm:w-48">
                        <SelectValue placeholder="Group" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="all">All groups</SelectItem>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {groupNames.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <Select value={specFilter} onValueChange={setSpecFilter}>
                      <SelectTrigger className="w-full shrink-0 sm:w-48">
                        <SelectValue placeholder="Specialization" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="all">All specializations</SelectItem>
                          <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                          {specNames.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  disabled={!search.trim() && groupFilter === 'all' && specFilter === 'all'}
                  aria-label="Clear filters"
                  title="Clear filters"
                  onClick={() => {
                    setSearch('');
                    setGroupFilter('all');
                    setSpecFilter('all');
                  }}
                >
                  <FilterX className="size-4" />
                </Button>
                <TableSortSelect
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onSort={onSort}
                  onSetSort={setSort}
                  onClear={() => setSort('')}
                  options={kind === 'individual' ? INDIVIDUAL_SORT_OPTIONS : GROUP_SORT_OPTIONS}
                  defaultLabel="Rank"
                  className="lg:w-44 md:hidden"
                />
              </div>

              {rows.length === 0 && !board?.pending ? (
                <p className="text-sm text-muted-foreground">
                  {period === 'daily'
                    ? 'No attempts yet — rankings appear as students start the quiz.'
                    : 'No rankings yet.'}
                </p>
              ) : (
                <>
                  <div className="overflow-hidden rounded-lg border">
                    <Table
                      stickyFirst
                      minWidth={kind === 'individual' ? 'min-w-[48rem]' : 'min-w-[36rem]'}
                    >
                      <TableHeader>
                        <TableRow>
                          <SortableHead
                            label="Rank"
                            column="rank"
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                          />
                          <SortableHead
                            label={kind === 'individual' ? 'Student' : 'Group'}
                            column="name"
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                            align="start"
                          />
                          {kind === 'individual' ? (
                            <>
                              <SortableHead
                                label="Group"
                                column="group"
                                sortBy={sortBy}
                                sortDir={sortDir}
                                onSort={onSort}
                                align="start"
                              />
                              <SortableHead
                                label="Specialization"
                                column="specialization"
                                sortBy={sortBy}
                                sortDir={sortDir}
                                onSort={onSort}
                                align="start"
                              />
                            </>
                          ) : (
                            <SortableHead
                              label="Members"
                              column="members"
                              sortBy={sortBy}
                              sortDir={sortDir}
                              onSort={onSort}
                              align="end"
                            />
                          )}
                          {kind === 'individual' ? (
                            <SortableHead
                              label="Attempted"
                              column="attempted"
                              sortBy={sortBy}
                              sortDir={sortDir}
                              onSort={onSort}
                              align="end"
                            />
                          ) : null}
                          <SortableHead
                            label="Total"
                            column="total"
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                            align="end"
                          />
                          <SortableHead
                            label="Score"
                            column="score"
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                            align="end"
                          />
                          <SortableHead
                            label="Percentage"
                            column="percentage"
                            sortBy={sortBy}
                            sortDir={sortDir}
                            onSort={onSort}
                            align="end"
                          />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {kind === 'individual'
                          ? (pageRows as IndividualRow[]).map((r) => (
                              <TableRow
                                key={r.studentId}
                                className={cn(
                                  !r.attempted && 'text-muted-foreground',
                                  'cursor-pointer',
                                )}
                                {...breakdownRowProps(() =>
                                  setTarget({
                                    kind: 'individual',
                                    id: r.studentId,
                                    name: r.fullName,
                                  }),
                                )}
                              >
                                <TableCell>
                                  <RankBadge rank={r.rank} />
                                </TableCell>
                                <TableCell align="start" wrap>
                                  <div className="min-w-0">
                                    <p className="font-medium text-foreground">{r.fullName}</p>
                                    <p className="text-xs text-muted-foreground break-all">
                                      {r.email}
                                    </p>
                                  </div>
                                </TableCell>
                                <TableCell align="start" wrap>
                                  {r.groupName ?? '—'}
                                </TableCell>
                                <TableCell align="start" wrap>
                                  {r.specializationName ?? '—'}
                                </TableCell>
                                <TableCell align="end" className="tabular-nums">
                                  {period === 'daily'
                                    ? r.status === 'in_progress'
                                      ? 'In progress'
                                      : r.attempted
                                        ? 'Submitted'
                                        : '—'
                                    : `${r.quizzesAttempted ?? 0}/${r.quizCount ?? board?.quizCount ?? 0}`}
                                </TableCell>
                                <TableCell align="end" className="tabular-nums">
                                  {r.total ?? '—'}
                                </TableCell>
                                <TableCell
                                  align="end"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {r.score}
                                </TableCell>
                                <TableCell align="end" className="font-medium tabular-nums">
                                  {r.percentage == null ? '—' : `${r.percentage}%`}
                                </TableCell>
                              </TableRow>
                            ))
                          : (pageRows as GroupRow[]).map((r) => (
                              <TableRow
                                key={r.groupId}
                                className={cn(
                                  !r.attempted && 'text-muted-foreground',
                                  'cursor-pointer',
                                )}
                                {...breakdownRowProps(() =>
                                  setTarget({ kind: 'group', id: r.groupId, name: r.groupName }),
                                )}
                              >
                                <TableCell>
                                  <RankBadge rank={r.rank} />
                                </TableCell>
                                <TableCell
                                  align="start"
                                  wrap
                                  className="font-medium text-foreground"
                                >
                                  {r.groupName}
                                </TableCell>
                                <TableCell align="end" className="tabular-nums">
                                  {r.memberCount}
                                </TableCell>
                                <TableCell align="end" className="tabular-nums">
                                  {r.total ?? '—'}
                                </TableCell>
                                <TableCell
                                  align="end"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {r.score}
                                </TableCell>
                                <TableCell align="end" className="font-medium tabular-nums">
                                  {r.percentage == null ? '—' : `${r.percentage}%`}
                                </TableCell>
                              </TableRow>
                            ))}
                      </TableBody>
                    </Table>
                  </div>
                  <AdminPagination
                    page={page}
                    pageSize={pageSize}
                    total={filtered.length}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </>
      )}
      <ScoreBreakdownDialog
        target={target}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
      />
    </PageShell>
  );
}
