import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Flame, Swords, Trophy, Zap } from 'lucide-react';
import { BrandBanner, BrandEmptyState } from '@/components/brand-arena';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDisplayDate, formatDisplayTime } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

type Kind = 'individual' | 'group';
type Period = 'daily' | 'overall';

type IndividualRow = {
  studentId: string;
  fullName: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  specializationName: string | null;
  score: number;
  quizPoints?: number;
  activityPoints?: number;
  attempted: boolean;
  status?: string;
  rank: number;
};

type GroupRow = {
  groupId: string;
  groupName: string;
  memberCount: number;
  attempted?: boolean;
  score: number;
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

type ScoreHistory = {
  summary: { quizPoints: number; activityPoints: number; total: number };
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
};

function isForbidden(err: unknown) {
  return err instanceof ApiError && err.status === 403;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function rowName(row: IndividualRow | GroupRow) {
  return 'fullName' in row ? row.fullName : row.groupName;
}

function rowKey(row: IndividualRow | GroupRow) {
  return 'studentId' in row ? row.studentId : row.groupId;
}

function isSelf(row: IndividualRow | GroupRow, userId: string | undefined, groupId: string | null | undefined) {
  if ('studentId' in row) return row.studentId === userId;
  return Boolean(groupId) && row.groupId === groupId;
}

function rankChipClass(rank: number) {
  if (rank === 1) return 'bg-medal-gold text-medal-gold-foreground';
  if (rank === 2) return 'bg-medal-silver text-medal-silver-foreground';
  if (rank === 3) return 'bg-medal-bronze text-medal-bronze-foreground';
  return 'bg-muted text-muted-foreground';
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

function Podium({ rows }: { rows: (IndividualRow | GroupRow)[] }) {
  const top = rows.filter((r) => r.attempted !== false).slice(0, 3);
  if (top.length === 0) return null;
  const order = [top[1], top[0], top[2]].filter((row): row is IndividualRow | GroupRow => row !== undefined);

  return (
    <div className="mb-2 flex items-end justify-center gap-3 px-2 pt-4">
      {order.map((r, i) => {
        const rank = r.rank;
        const name = rowName(r);
        const size = rank === 1 ? 'size-16 sm:size-20' : 'size-12 sm:size-14';
        return (
          <div
            key={rowKey(r)}
            className={cn(
              'flex flex-col items-center gap-2',
              rank === 1 ? 'w-28 sm:w-36' : 'w-24 sm:w-28',
            )}
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <div className="relative">
              <div
                className={cn(
                  'flex items-center justify-center rounded-full bg-muted text-sm font-semibold',
                  size,
                  rank === 1 && 'ring-2 ring-medal-gold',
                  rank === 2 && 'ring-2 ring-medal-silver',
                  rank === 3 && 'ring-2 ring-medal-bronze',
                )}
              >
                {initials(name)}
              </div>
              <span
                className={cn(
                  'absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full text-xs font-bold shadow-sm',
                  rankChipClass(rank),
                )}
              >
                {rank}
              </span>
            </div>
            <p className="w-full truncate text-center text-sm font-semibold">{name}</p>
            <p className="text-xs font-medium text-muted-foreground">{r.score} pts</p>
          </div>
        );
      })}
    </div>
  );
}

function scoreBreakdown(row: IndividualRow | GroupRow, period: Period) {
  if (period !== 'overall') return null;
  if ('studentId' in row) {
    if (row.quizPoints == null && row.activityPoints == null) return null;
    return `Quiz ${row.quizPoints ?? 0} · Activities ${row.activityPoints ?? 0}`;
  }
  if (row.memberPoints == null && row.activityPoints == null && row.quizPoints == null) return null;
  return `Students ${row.memberPoints ?? row.quizPoints ?? 0} · Activities ${row.activityPoints ?? 0}`;
}

function rankMeta(row: IndividualRow | GroupRow, individual: boolean) {
  if (individual) return 'studentId' in row ? (row.groupName ?? '—') : '—';
  return 'memberCount' in row ? `${row.memberCount}` : '—';
}

function rowStatusNote(row: IndividualRow | GroupRow, period: Period) {
  return (
    scoreBreakdown(row, period) ??
    ('studentId' in row && row.status === 'in_progress' ? 'In progress' : null)
  );
}

function leaderboardColgroup(individual: boolean) {
  return (
    <colgroup>
      <col className="w-12" />
      <col />
      <col className={individual ? 'w-28 sm:w-36' : 'w-24 sm:w-28'} />
      <col className="w-20" />
    </colgroup>
  );
}

function LeaderboardRowCells({
  row,
  period,
  mine,
  individual,
}: {
  row: IndividualRow | GroupRow;
  period: Period;
  mine: boolean;
  individual: boolean;
}) {
  const name = rowName(row);
  const statusNote = rowStatusNote(row, period);
  return (
    <>
      <TableCell className="px-2 text-center align-middle">
        <span
          className={cn(
            'mx-auto flex size-7 items-center justify-center rounded-full text-xs font-bold',
            row.rank <= 3 ? rankChipClass(row.rank) : 'text-sm font-semibold text-muted-foreground',
            mine && row.rank > 3 && 'bg-primary text-primary-foreground',
          )}
        >
          {row.rank}
        </span>
      </TableCell>
      <TableCell className="align-middle">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold',
              mine && 'bg-primary/15 text-primary',
            )}
          >
            {initials(name)}
          </div>
          <div className="min-w-0">
            <p className={cn('font-medium wrap-break-word', mine && 'font-semibold text-foreground')}>{name}</p>
            {statusNote ? <p className="text-xs text-muted-foreground wrap-break-word">{statusNote}</p> : null}
          </div>
        </div>
      </TableCell>
      <TableCell className="align-middle text-muted-foreground wrap-break-word">
        {rankMeta(row, individual)}
      </TableCell>
      <TableCell
        className={cn(
          'whitespace-nowrap text-right align-middle font-semibold tabular-nums',
          mine ? 'text-primary' : 'text-foreground',
        )}
      >
        {row.score} pts
      </TableCell>
    </>
  );
}

function YouBar({
  row,
  period,
  onOpen,
}: {
  row: IndividualRow | GroupRow;
  period: Period;
  onOpen: () => void;
}) {
  const individual = 'studentId' in row;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      className="sticky top-0 z-10 w-full cursor-pointer overflow-hidden rounded-xl border border-primary/25 bg-primary/8 shadow-xs backdrop-blur-sm transition hover:bg-primary/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="View your score breakdown"
    >
      <Table className="table-fixed">
        {leaderboardColgroup(individual)}
        <TableBody>
          <TableRow className="border-0 bg-transparent shadow-[inset_3px_0_0_0_var(--primary)] hover:bg-transparent">
            <LeaderboardRowCells row={row} period={period} mine individual={individual} />
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

function RankList({
  rows,
  userId,
  groupId,
  period,
  onOpenSelf,
}: {
  rows: (IndividualRow | GroupRow)[];
  userId?: string;
  groupId?: string | null;
  period: Period;
  onOpenSelf: () => void;
}) {
  const individual = rows.some((r) => 'studentId' in r);

  return (
    <Table className="table-fixed">
      {leaderboardColgroup(individual)}
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="w-12 px-2 text-center">#</TableHead>
          <TableHead>{individual ? 'Student' : 'Group'}</TableHead>
          <TableHead>{individual ? 'Group' : 'Members'}</TableHead>
          <TableHead className="text-right">Score</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => {
          const mine = isSelf(r, userId, groupId);
          return (
            <TableRow
              key={rowKey(r)}
              className={cn(
                mine &&
                  'cursor-pointer bg-primary/8 shadow-[inset_3px_0_0_0_var(--primary)] hover:bg-primary/12',
              )}
              onClick={mine ? onOpenSelf : undefined}
              onKeyDown={
                mine
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') onOpenSelf();
                    }
                  : undefined
              }
              tabIndex={mine ? 0 : undefined}
            >
              <LeaderboardRowCells row={r} period={period} mine={mine} individual={individual} />
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function LeaderboardPage() {
  const { user, features } = useAuth();
  const groupVisible = features.groupLeaderboardEnabled;
  const [kind, setKind] = useState<Kind>(groupVisible ? 'group' : 'individual');
  const [period, setPeriod] = useState<Period>('daily');
  const [breakdownOpen, setBreakdownOpen] = useState(false);

  useEffect(() => {
    if (!groupVisible && kind === 'group') setKind('individual');
  }, [groupVisible, kind]);

  const dailyPath =
    kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overallPath =
    kind === 'individual' ? '/api/leaderboards/overall/individual' : '/api/leaderboards/overall/group';

  const daily = useQuery({
    queryKey: ['lb', 'daily', kind],
    queryFn: () => api<Board>(dailyPath),
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: 15_000,
  });
  const overall = useQuery({
    queryKey: ['lb', 'overall', kind],
    queryFn: () => api<Board>(overallPath),
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: 15_000,
  });
  const scoreHistory = useQuery({
    queryKey: ['student-score-history'],
    queryFn: () => api<ScoreHistory>('/api/students/me/history'),
    enabled: breakdownOpen && user?.role === 'student',
  });

  const overallVisible = !isForbidden(overall.error);

  useEffect(() => {
    if (!overallVisible && period === 'overall') setPeriod('daily');
  }, [overallVisible, period]);

  const boardQuery = period === 'daily' ? daily : overall;
  const board = boardQuery.data;
  const rows = useMemo(() => (board?.rows ?? []) as (IndividualRow | GroupRow)[], [board]);
  const selfRow = rows.find((r) => isSelf(r, user?.id, user?.groupId));
  const updated = formatUpdated(board?.updatedAt ?? board?.releasedAt);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="font-display text-3xl font-extrabold">Leaderboard</h1>
        <p className="text-sm text-muted-foreground">{user?.group?.name ? `Your group: ${user.group.name}` : ''}</p>
      </div>

      <BrandBanner kicker="The arena" title="Compete. Climb. Conquer." icons={ARENA_ICONS} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {groupVisible ? (
          <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)} className="w-full min-w-0 sm:flex-1">
            <TabsList>
              <TabsTrigger value="individual">Individual</TabsTrigger>
              <TabsTrigger value="group">Group</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : null}
        <ToggleGroup
          type="single"
          value={period}
          onValueChange={(v) => {
            if (v) setPeriod(v as Period);
          }}
          variant="outline"
          className="flex w-full min-w-0 gap-1 rounded-xl border border-border bg-muted p-1.5 shadow-sm sm:flex-1 data-[variant=outline]:shadow-sm"
        >
          <ToggleGroupItem value="daily" className="h-9 flex-1 rounded-md data-[spacing=0]:rounded-md">
            Today
          </ToggleGroupItem>
          {overallVisible ? (
            <ToggleGroupItem value="overall" className="h-9 flex-1 rounded-md data-[spacing=0]:rounded-md">
              Overall
            </ToggleGroupItem>
          ) : null}
        </ToggleGroup>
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
          <Skeleton className="h-12 w-full" />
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
          {rows.some((r) => r.rank <= 3 && r.attempted !== false) ? (
            <Card>
              <CardContent className="pt-4">
                <Podium rows={rows} />
              </CardContent>
            </Card>
          ) : null}
          {selfRow ? <YouBar row={selfRow} period={period} onOpen={() => setBreakdownOpen(true)} /> : null}
          <Card>
            <CardContent className="pt-4">
              {rows.length === 0 ? (
                <EmptyLeaderboardArena period={period} kind={kind} />
              ) : (
                <>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Full leaderboard
                  </p>
                  <RankList
                    rows={rows}
                    userId={user?.id}
                    groupId={user?.groupId}
                    period={period}
                    onOpenSelf={() => setBreakdownOpen(true)}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Dialog open={breakdownOpen} onOpenChange={setBreakdownOpen}>
        <DialogContent className="max-h-[88svh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Your score breakdown</DialogTitle>
            <DialogDescription>
              Quiz-wise and activity-wise points used to explain your leaderboard total.
            </DialogDescription>
          </DialogHeader>
          {scoreHistory.isPending ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : scoreHistory.isError ? (
            <Alert variant="destructive">
              <AlertDescription>Could not load your score breakdown.</AlertDescription>
            </Alert>
          ) : scoreHistory.data ? (
            <div className="flex flex-col gap-5">
              <section>
                <h3 className="mb-2 font-display font-semibold">Quiz scores</h3>
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Quiz</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {scoreHistory.data.attempts.length ? (
                        scoreHistory.data.attempts.map((attempt) => (
                          <TableRow key={attempt.id}>
                            <TableCell className="font-medium">{attempt.quizName}</TableCell>
                            <TableCell>{formatDisplayDate(attempt.scheduledDate)}</TableCell>
                            <TableCell className="capitalize">{attempt.status.replace('_', ' ')}</TableCell>
                            <TableCell className="text-right">
                              {attempt.score == null ? 'Hidden' : `${attempt.score} / ${attempt.maxScore}`}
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
                        <TableCell colSpan={3}>Quiz points</TableCell>
                        <TableCell className="text-right">{scoreHistory.data.summary.quizPoints}</TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </section>
              <section>
                <h3 className="mb-2 font-display font-semibold">Activity scores</h3>
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Activity</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...scoreHistory.data.activities, ...scoreHistory.data.groupActivities].length ? (
                        [...scoreHistory.data.activities.map((entry) => ({ ...entry, type: 'Individual' })),
                          ...scoreHistory.data.groupActivities.map((entry) => ({ ...entry, type: 'Group' }))].map(
                          (entry) => (
                            <TableRow key={`${entry.type}-${entry.id}`}>
                              <TableCell className="font-medium">{entry.name}</TableCell>
                              <TableCell>{entry.type}</TableCell>
                              <TableCell>{formatDisplayDate(entry.activityDate)}</TableCell>
                              <TableCell className="text-right">
                                {entry.marks} / {entry.maxMarks}
                              </TableCell>
                            </TableRow>
                          ),
                        )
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
                        <TableCell colSpan={3}>Leaderboard activity points</TableCell>
                        <TableCell className="text-right">{scoreHistory.data.summary.activityPoints}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell colSpan={3} className="font-bold">Combined total</TableCell>
                        <TableCell className="text-right font-bold">{scoreHistory.data.summary.total}</TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
              </section>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
