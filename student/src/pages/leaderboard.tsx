import { useEffect, useMemo, useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Flame, Swords, Trophy, Zap } from 'lucide-react';
import { BrandBanner, BrandEmptyState } from '@/components/brand-arena';
import { RankHighlights } from '@/components/rank-highlights';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import { formatDisplayDate, formatDisplayTime } from '@/lib/format-datetime';
import { isSocketConnected } from '@/lib/socket';
import {
  groupHighlight,
  individualHighlight,
  pickHighlights,
  type HighlightRow,
} from '@/lib/leaderboard-highlights';
import { cn } from '@/lib/utils';

type Kind = 'individual' | 'group';
type Period = 'daily' | 'overall';
type PortalRole = 'student' | 'mentor';

type IndividualRow = {
  studentId: string;
  fullName: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  specializationName: string | null;
  score: number;
  total?: number;
  percentage?: number | null;
  quizPoints?: number;
  activityPoints?: number;
  attempted: boolean;
  status?: string;
  quizzesAttempted?: number;
  rank: number;
};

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
  quizCount?: number;
  rows: IndividualRow[] | GroupRow[];
};

type BreakdownTarget =
  | { kind: 'individual'; id: string; name: string; useMeHistory?: boolean }
  | { kind: 'group'; id: string; name: string; useMeGroupHistory?: boolean };

type StudentHistory = {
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

function isForbidden(err: unknown) {
  return err instanceof ApiError && err.status === 403;
}

function rowName(row: IndividualRow | GroupRow) {
  return 'fullName' in row ? row.fullName : row.groupName;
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
        'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
        rankChipClass(rank),
      )}
    >
      {rank}
    </span>
  );
}

function formatUpdated(iso?: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const time = formatDisplayTime(d);
  const today = formatDisplayDate(new Date());
  if (formatDisplayDate(d) === today) return `Today, ${time}`;
  return `${formatDisplayDate(d)} - ${time}`;
}

function scoreLabel(score: number | null, maxScore: number) {
  return score == null ? 'Hidden' : `${score} / ${maxScore}`;
}

function isStudentSelf(row: IndividualRow | GroupRow, userId?: string, groupId?: string | null) {
  if ('studentId' in row) return row.studentId === userId;
  return Boolean(groupId) && row.groupId === groupId;
}

function isHighlighted(
  row: IndividualRow | GroupRow,
  role: PortalRole | undefined,
  userId?: string,
  groupId?: string | null,
) {
  if (role === 'student') return isStudentSelf(row, userId, groupId);
  if (role === 'mentor') {
    if ('studentId' in row) return Boolean(groupId) && row.groupId === groupId;
    return Boolean(groupId) && row.groupId === groupId;
  }
  return false;
}

function isClickable(
  row: IndividualRow | GroupRow,
  kind: Kind,
  role: PortalRole | undefined,
  userId?: string,
  groupId?: string | null,
) {
  if (role === 'student') {
    if (kind === 'individual') return 'studentId' in row && row.studentId === userId;
    return 'groupId' in row && Boolean(groupId) && row.groupId === groupId;
  }
  if (role === 'mentor') {
    if (kind === 'individual')
      return 'studentId' in row && Boolean(groupId) && row.groupId === groupId;
    return 'groupId' in row && Boolean(groupId) && row.groupId === groupId;
  }
  return false;
}

function breakdownTargetForRow(
  row: IndividualRow | GroupRow,
  role: PortalRole | undefined,
  userId?: string,
): BreakdownTarget {
  if ('studentId' in row) {
    return {
      kind: 'individual',
      id: row.studentId,
      name: row.fullName,
      useMeHistory: role === 'student' && row.studentId === userId,
    };
  }
  return {
    kind: 'group',
    id: row.groupId,
    name: row.groupName,
    useMeGroupHistory: role === 'student',
  };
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

function highlightBadge(
  row: HighlightRow,
  kind: Kind,
  role: PortalRole | undefined,
  userId?: string,
  groupId?: string | null,
) {
  if (role === 'student') {
    if (kind === 'individual' && row.id === userId) return 'You';
    if (kind === 'group' && row.id === groupId) return 'Your group';
  }
  if (role === 'mentor') {
    if (kind === 'group' && row.id === groupId) return 'Your group';
    if (kind === 'individual' && row.groupId === groupId) return 'Member';
  }
  return null;
}

const ARENA_ICONS = [Trophy, Swords, Flame] as const;

function EmptyLeaderboardArena({ period, kind }: { period: Period; kind: Kind }) {
  const { user } = useAuth();
  const daily = period === 'daily';
  const group = kind === 'group';
  const title = group
    ? daily
      ? 'Your squad can own the board'
      : 'Group glory still up for grabs'
    : daily
      ? 'Be first on the board'
      : 'The overall race hasn’t started';
  const description = group
    ? daily
      ? 'No squad has scored yet. Finish today’s quiz together and put your group on the podium.'
      : 'Overall group ranks combine member scores with group activity marks. Rally your teammates and climb.'
    : daily
      ? 'Nobody has locked in a score yet. Take the quiz, climb the ranks, and make the rest chase you.'
      : 'Overall rankings combine quiz points and individual activity marks. Jump in, stack points, and claim your spot.';

  return (
    <BrandEmptyState
      kicker={daily ? 'Arena open' : 'Season standings'}
      title={title}
      description={description}
      icons={ARENA_ICONS}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
          <Zap className="size-3.5 text-primary" />
          Score high
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
          <Trophy className="size-3.5 text-brand-green" />
          Climb fast
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
          <Flame className="size-3.5 text-primary" />
          Stay on top
        </span>
      </div>
      {daily && user?.role === 'student' ? (
        <Button asChild className="mt-1">
          <Link to="/quiz">
            <Zap className="size-4" />
            Enter today’s quiz
          </Link>
        </Button>
      ) : null}
    </BrandEmptyState>
  );
}

function pendingCopy(reason?: string) {
  if (reason === 'no_quiz') return 'No quiz is scheduled yet.';
  return 'Leaderboard is pending.';
}

function attemptedLabel(row: IndividualRow, period: Period, quizCount?: number) {
  if (period === 'daily') {
    if (row.status === 'in_progress') return 'In progress';
    return row.attempted ? 'Submitted' : '—';
  }
  return `${row.quizzesAttempted ?? 0}/${quizCount ?? 0}`;
}

function ScoreBreakdownDialog({
  target,
  onOpenChange,
}: {
  target: BreakdownTarget | null;
  onOpenChange: (open: boolean) => void;
}) {
  const studentHistoryPath =
    target?.kind === 'individual'
      ? target.useMeHistory
        ? '/api/students/me/history'
        : `/api/students/${target.id}/history`
      : null;
  const groupHistoryPath =
    target?.kind === 'group'
      ? target.useMeGroupHistory
        ? '/api/students/me/group-history'
        : `/api/groups/${target.id}/history`
      : null;

  const studentHistory = useQuery({
    queryKey: ['portal-student-history', studentHistoryPath],
    queryFn: () => api<StudentHistory>(studentHistoryPath!),
    enabled: Boolean(studentHistoryPath),
  });
  const groupHistory = useQuery({
    queryKey: ['portal-group-history', groupHistoryPath],
    queryFn: () => api<GroupHistory>(groupHistoryPath!),
    enabled: Boolean(groupHistoryPath),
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
              <h3 className="mb-2 font-display font-semibold">Quiz scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Quiz
                      </TableHead>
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
                        <TableCell colSpan={4} className="text-muted-foreground">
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
              <h3 className="mb-2 font-display font-semibold">Activity scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Activity
                      </TableHead>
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
                        <TableCell colSpan={4} className="text-muted-foreground">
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
              <h3 className="mb-2 font-display font-semibold">Reflection scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Reflection
                      </TableHead>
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
                        <TableCell colSpan={4} className="text-muted-foreground">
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
              <h3 className="mb-2 font-display font-semibold">Quiz scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Quiz
                      </TableHead>
                      <TableHead align="start" wrap>
                        Student
                      </TableHead>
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
                        <TableCell colSpan={5} className="text-muted-foreground">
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
              <h3 className="mb-2 font-display font-semibold">Activity scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Activity
                      </TableHead>
                      <TableHead align="start">Type</TableHead>
                      <TableHead align="start" wrap>
                        Student
                      </TableHead>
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
                        <TableCell colSpan={5} className="text-muted-foreground">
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
              <h3 className="mb-2 font-display font-semibold">Reflection scores</h3>
              <div className="overflow-hidden rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead align="start" wrap>
                        Reflection
                      </TableHead>
                      <TableHead align="start" wrap>
                        Student
                      </TableHead>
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
                        <TableCell colSpan={5} className="text-muted-foreground">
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

function StickySelfBar({
  row,
  kind,
  period,
  quizCount,
  onOpen,
}: {
  row: IndividualRow | GroupRow;
  kind: Kind;
  period: Period;
  quizCount?: number;
  onOpen: () => void;
}) {
  const label = kind === 'group' ? 'Your group' : 'You';

  return (
    <div
      {...breakdownRowProps(onOpen)}
      className="sticky top-0 z-10 w-full cursor-pointer overflow-x-auto rounded-xl border border-primary/25 bg-primary/8 shadow-xs backdrop-blur-sm transition hover:bg-primary/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={`View ${label.toLowerCase()} score breakdown`}
    >
      <Table>
        <TableBody>
          <TableRow className="border-0 bg-transparent shadow-[inset_3px_0_0_0_var(--primary)] hover:bg-transparent">
            <TableCell>
              <RankBadge rank={row.rank} />
            </TableCell>
            <TableCell align="start" wrap>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{rowName(row)}</p>
                <Badge variant="secondary">{label}</Badge>
              </div>
            </TableCell>
            {kind === 'individual' ? (
              <>
                <TableCell align="start" wrap className="text-muted-foreground">
                  {'groupName' in row ? (row.groupName ?? '—') : '—'}
                </TableCell>
                <TableCell align="end" className="tabular-nums text-muted-foreground">
                  {'studentId' in row ? attemptedLabel(row, period, quizCount) : '—'}
                </TableCell>
              </>
            ) : (
              <TableCell align="end" className="tabular-nums text-muted-foreground">
                {'memberCount' in row ? row.memberCount : '—'}
              </TableCell>
            )}
            <TableCell align="end" className="tabular-nums">
              {row.total ?? '—'}
            </TableCell>
            <TableCell align="end" className="font-semibold tabular-nums text-primary">
              {row.score}
            </TableCell>
            <TableCell align="end" className="font-medium tabular-nums text-primary">
              {row.percentage == null ? '—' : `${row.percentage}%`}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

function LeaderboardTable({
  rows,
  kind,
  period,
  quizCount,
  role,
  userId,
  groupId,
  onOpenRow,
}: {
  rows: (IndividualRow | GroupRow)[];
  kind: Kind;
  period: Period;
  quizCount?: number;
  role: PortalRole | undefined;
  userId?: string;
  groupId?: string | null;
  onOpenRow: (row: IndividualRow | GroupRow) => void;
}) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table stickyFirst minWidth={kind === 'individual' ? 'min-w-[48rem]' : 'min-w-[36rem]'}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Rank</TableHead>
            <TableHead align="start" wrap>
              {kind === 'individual' ? 'Student' : 'Group'}
            </TableHead>
            {kind === 'individual' ? (
              <>
                <TableHead align="start" wrap>
                  Group
                </TableHead>
                <TableHead align="start" wrap>
                  Specialization
                </TableHead>
                <TableHead align="end">Attempted</TableHead>
              </>
            ) : (
              <TableHead align="end">Members</TableHead>
            )}
            <TableHead align="end">Total</TableHead>
            <TableHead align="end">Score</TableHead>
            <TableHead align="end">Percentage</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {kind === 'individual'
            ? (rows as IndividualRow[]).map((row) => {
                const highlighted = isHighlighted(row, role, userId, groupId);
                const clickable = isClickable(row, kind, role, userId, groupId);
                const badge =
                  role === 'student' && row.studentId === userId
                    ? 'You'
                    : role === 'mentor' && row.groupId === groupId
                      ? 'Member'
                      : null;
                return (
                  <TableRow
                    key={row.studentId}
                    className={cn(
                      !row.attempted && 'text-muted-foreground',
                      highlighted && 'bg-primary/8 shadow-[inset_3px_0_0_0_var(--primary)]',
                      clickable && 'cursor-pointer hover:bg-primary/12',
                    )}
                    {...(clickable ? breakdownRowProps(() => onOpenRow(row)) : {})}
                  >
                    <TableCell>
                      <RankBadge rank={row.rank} />
                    </TableCell>
                    <TableCell align="start" wrap>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={cn('font-medium', highlighted && 'font-semibold')}>
                          {row.fullName}
                        </p>
                        {badge ? <Badge variant="secondary">{badge}</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.groupName ?? '—'}
                    </TableCell>
                    <TableCell align="start" wrap>
                      {row.specializationName ?? '—'}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {attemptedLabel(row, period, quizCount)}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.total ?? '—'}
                    </TableCell>
                    <TableCell align="end" className="font-semibold tabular-nums">
                      {row.score}
                    </TableCell>
                    <TableCell align="end" className="font-medium tabular-nums">
                      {row.percentage == null ? '—' : `${row.percentage}%`}
                    </TableCell>
                  </TableRow>
                );
              })
            : (rows as GroupRow[]).map((row) => {
                const highlighted = isHighlighted(row, role, userId, groupId);
                const clickable = isClickable(row, kind, role, userId, groupId);
                const badge = highlighted ? 'Your group' : null;
                return (
                  <TableRow
                    key={row.groupId}
                    className={cn(
                      !row.attempted && 'text-muted-foreground',
                      highlighted && 'bg-primary/8 shadow-[inset_3px_0_0_0_var(--primary)]',
                      clickable && 'cursor-pointer hover:bg-primary/12',
                    )}
                    {...(clickable ? breakdownRowProps(() => onOpenRow(row)) : {})}
                  >
                    <TableCell>
                      <RankBadge rank={row.rank} />
                    </TableCell>
                    <TableCell align="start" wrap>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className={cn('font-medium', highlighted && 'font-semibold')}>
                          {row.groupName}
                        </p>
                        {badge ? <Badge variant="secondary">{badge}</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.memberCount}
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.total ?? '—'}
                    </TableCell>
                    <TableCell align="end" className="font-semibold tabular-nums">
                      {row.score}
                    </TableCell>
                    <TableCell align="end" className="font-medium tabular-nums">
                      {row.percentage == null ? '—' : `${row.percentage}%`}
                    </TableCell>
                  </TableRow>
                );
              })}
        </TableBody>
      </Table>
    </div>
  );
}

export function LeaderboardPage() {
  const { user, features } = useAuth();
  const individualVisible = features.individualLeaderboardEnabled;
  const groupVisible = features.groupLeaderboardEnabled;
  const [kind, setKind] = useState<Kind>(() => {
    if (groupVisible && !individualVisible) return 'group';
    return 'individual';
  });
  const [period, setPeriod] = useState<Period>('daily');
  const [breakdownTarget, setBreakdownTarget] = useState<BreakdownTarget | null>(null);

  const role = user?.role as PortalRole | undefined;
  const userId = user?.id;
  const groupId = user?.groupId;

  const todayEnabled =
    kind === 'individual' ? features.individualTodayEnabled : features.groupTodayEnabled;
  const overallEnabled =
    kind === 'individual' ? features.individualOverallEnabled : features.groupOverallEnabled;

  useEffect(() => {
    if (!groupVisible && kind === 'group') setKind('individual');
    if (!individualVisible && kind === 'individual' && groupVisible) setKind('group');
  }, [groupVisible, individualVisible, kind]);

  useEffect(() => {
    if (!todayEnabled && overallEnabled) setPeriod('overall');
    else if (!overallEnabled && todayEnabled) setPeriod('daily');
  }, [todayEnabled, overallEnabled]);

  const dailyPath =
    kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overallPath =
    kind === 'individual'
      ? '/api/leaderboards/overall/individual'
      : '/api/leaderboards/overall/group';

  const daily = useQuery({
    queryKey: ['lb', 'daily', kind],
    queryFn: () => api<Board>(dailyPath, { skipGlobalLoading: true }),
    enabled: todayEnabled,
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: () => (isSocketConnected() ? 60_000 : 15_000),
  });
  const overall = useQuery({
    queryKey: ['lb', 'overall', kind],
    queryFn: () => api<Board>(overallPath, { skipGlobalLoading: true }),
    enabled: overallEnabled,
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: () => (isSocketConnected() ? 60_000 : 15_000),
  });

  const overallVisible = overallEnabled && !isForbidden(overall.error);
  const showKindTabs = individualVisible && groupVisible;
  const showPeriodToggle = todayEnabled && overallVisible;

  useEffect(() => {
    if (!overallVisible && period === 'overall' && todayEnabled) setPeriod('daily');
  }, [overallVisible, period, todayEnabled]);

  const boardQuery = period === 'daily' ? daily : overall;
  const board = boardQuery.data;
  const rows = useMemo(() => (board?.rows ?? []) as (IndividualRow | GroupRow)[], [board]);
  const updated = formatUpdated(board?.updatedAt ?? board?.releasedAt);

  const highlights = useMemo(() => {
    if (kind === 'individual') {
      return pickHighlights(rows as IndividualRow[], individualHighlight);
    }
    return pickHighlights(rows as GroupRow[], groupHighlight);
  }, [rows, kind]);

  const highlightEmptyLabel =
    period === 'daily'
      ? 'No attempts yet — rankings appear as students start the quiz.'
      : 'No rankings yet.';

  const stickyRow = useMemo(() => {
    if (role === 'student') {
      return rows.find((row) => isStudentSelf(row, userId, groupId));
    }
    if (role === 'mentor' && kind === 'group') {
      return rows.find((row) => 'groupId' in row && row.groupId === groupId);
    }
    return undefined;
  }, [rows, role, kind, userId, groupId]);

  function openBreakdown(row: IndividualRow | GroupRow) {
    setBreakdownTarget(breakdownTargetForRow(row, role, userId));
  }

  if (!individualVisible && !groupVisible) {
    return (
      <PageShell>
        <div>
          <h1 className="font-display text-3xl font-extrabold">Leaderboard</h1>
          <p className="text-sm text-muted-foreground">Leaderboards are not available right now.</p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div>
        <h1 className="font-display text-3xl font-extrabold">Leaderboard</h1>
        <p className="text-sm text-muted-foreground">
          {user?.group?.name ? `Your group: ${user.group.name}` : ''}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Note: Marks are based on Quiz, Reflection &amp; Activity attempts and submissions.
        </p>
      </div>

      <BrandBanner kicker="The arena" title="Compete. Climb. Conquer." icons={ARENA_ICONS} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {showKindTabs ? (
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
        ) : (
          <p className="text-sm font-medium text-muted-foreground">
            {kind === 'individual' ? 'Individual' : 'Group'}
          </p>
        )}
        {showPeriodToggle ? (
          <ToggleGroup
            type="single"
            value={period}
            onValueChange={(v) => {
              if (v) setPeriod(v as Period);
            }}
            variant="outline"
            className="flex w-full min-w-0 gap-1 rounded-full border border-border bg-muted p-1.5 shadow-sm sm:flex-1 data-[variant=outline]:shadow-sm"
          >
            <ToggleGroupItem
              value="daily"
              className="h-9 flex-1 rounded-full border-0 shadow-none data-[spacing=0]:rounded-full data-[spacing=0]:shadow-none data-[spacing=0]:first:rounded-full data-[spacing=0]:last:rounded-full data-[state=on]:bg-card data-[state=on]:text-primary data-[state=on]:shadow-sm"
            >
              Today
            </ToggleGroupItem>
            <ToggleGroupItem
              value="overall"
              className="h-9 flex-1 rounded-full border-0 shadow-none data-[spacing=0]:rounded-full data-[spacing=0]:shadow-none data-[spacing=0]:first:rounded-full data-[spacing=0]:last:rounded-full data-[state=on]:bg-card data-[state=on]:text-primary data-[state=on]:shadow-sm"
            >
              Overall
            </ToggleGroupItem>
          </ToggleGroup>
        ) : null}
      </div>

      {board && !board.pending ? (
        <p className="text-xs text-muted-foreground">
          {period === 'daily' && board.quizName ? board.quizName : null}
          {period === 'overall' && board.quizCount != null
            ? kind === 'individual'
              ? `Across ${board.quizCount} quizzes + individual activities`
              : `Member scores + group activities · ${board.quizCount} quizzes`
            : null}
          {updated ? ` · Last updated ${updated}` : null}
        </p>
      ) : null}

      {boardQuery.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-48 w-full" />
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
      ) : board?.pending ? (
        <Alert variant="warning">
          <AlertDescription>{pendingCopy(board.reason)}</AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-col gap-3">
          <RankHighlights
            kind={kind}
            top={highlights.top}
            bottom={highlights.bottom}
            emptyLabel={highlightEmptyLabel}
            rowBadge={(row) => highlightBadge(row, kind, role, userId, groupId)}
          />

          {stickyRow && isClickable(stickyRow, kind, role, userId, groupId) ? (
            <StickySelfBar
              row={stickyRow}
              kind={kind}
              period={period}
              quizCount={board?.quizCount}
              onOpen={() => openBreakdown(stickyRow)}
            />
          ) : null}

          <Card>
            <CardContent className="pt-4">
              {rows.length === 0 ? (
                <EmptyLeaderboardArena period={period} kind={kind} />
              ) : (
                <>
                  <p className="mb-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Full leaderboard
                  </p>
                  <LeaderboardTable
                    rows={rows}
                    kind={kind}
                    period={period}
                    quizCount={board?.quizCount}
                    role={role}
                    userId={userId}
                    groupId={groupId}
                    onOpenRow={openBreakdown}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <ScoreBreakdownDialog
        target={breakdownTarget}
        onOpenChange={(open) => {
          if (!open) setBreakdownTarget(null);
        }}
      />
    </PageShell>
  );
}
