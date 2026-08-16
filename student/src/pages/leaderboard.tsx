import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Flame, Swords, Trophy, Zap } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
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

function EmptyLeaderboardArena({ period, kind }: { period: Period; kind: Kind }) {
  const daily = period === 'daily';
  const group = kind === 'group';

  return (
    <div className="relative overflow-hidden rounded-xl border border-brand-green/35 bg-[linear-gradient(145deg,color-mix(in_srgb,var(--brand-green)_14%,transparent),transparent_48%,color-mix(in_srgb,var(--medal-gold)_16%,transparent))] px-5 py-8 text-center sm:px-8">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-10 -right-8 size-36 rounded-full bg-medal-gold/15 blur-2xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-12 -left-10 size-40 rounded-full bg-brand-green/20 blur-2xl"
      />

      <div className="relative mx-auto flex max-w-sm flex-col items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="flex size-10 items-center justify-center rounded-full bg-medal-gold text-medal-gold-foreground shadow-sm">
            <Trophy className="size-5" />
          </span>
          <span className="flex size-10 items-center justify-center rounded-full bg-brand-green text-brand-green-foreground shadow-sm">
            <Swords className="size-5" />
          </span>
          <span className="flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm">
            <Flame className="size-5" />
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-[0.7rem] font-semibold tracking-[0.2em] text-brand-green uppercase">
            {daily ? 'Arena open' : 'Season standings'}
          </p>
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-foreground">
            {group
              ? daily
                ? 'Your squad can own the board'
                : 'Group glory still up for grabs'
              : daily
                ? 'Be first on the board'
                : 'The overall race hasn’t started'}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {group
              ? daily
                ? 'No squad has scored yet. Finish today’s quiz together and put your group on the podium.'
                : 'Overall group ranks combine member scores with group activity marks. Rally your teammates and climb.'
              : daily
                ? 'Nobody has locked in a score yet. Take the quiz, climb the ranks, and make the rest chase you.'
                : 'Overall rankings combine quiz points and individual activity marks. Jump in, stack points, and claim your spot.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
            <Zap className="size-3.5 text-medal-gold" />
            Score high
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
            <Trophy className="size-3.5 text-medal-gold" />
            Climb fast
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border bg-card/80 px-2.5 py-1">
            <Flame className="size-3.5 text-brand-green" />
            Stay on top
          </span>
        </div>

        {daily ? (
          <Button asChild className="mt-1">
            <Link to="/quiz">
              <Zap className="size-4" />
              Enter today’s quiz
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function pendingCopy(reason?: string) {
  if (reason === 'no_quiz') return 'No quiz is scheduled yet.';
  return 'Leaderboard is pending.';
}

function Podium({ rows }: { rows: (IndividualRow | GroupRow)[] }) {
  const top = rows.filter((r) => r.rank >= 1 && r.rank <= 3 && r.attempted !== false);
  if (top.length === 0) return null;
  const byRank = (rank: number) => top.find((r) => r.rank === rank);
  const order = [byRank(2), byRank(1), byRank(3)].filter(Boolean) as (IndividualRow | GroupRow)[];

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

function YouBar({ row, period }: { row: IndividualRow | GroupRow; period: Period }) {
  const name = rowName(row);
  const breakdown = scoreBreakdown(row, period);
  return (
    <div className="sticky top-0 z-10 rounded-xl border border-brand-green/40 bg-brand-green/15 px-3 py-2.5 shadow-sm backdrop-blur-sm">
      <div className="flex items-center gap-3">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold', rankChipClass(row.rank))}>
          {row.rank}
        </span>
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-green/25 text-xs font-semibold">
          {initials(name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">{breakdown ?? 'You'}</p>
        </div>
        <p className="shrink-0 text-sm font-semibold text-brand-green">{row.score} pts</p>
      </div>
    </div>
  );
}

function RankList({
  rows,
  userId,
  groupId,
  period,
}: {
  rows: (IndividualRow | GroupRow)[];
  userId?: string;
  groupId?: string | null;
  period: Period;
}) {
  return (
    <ul className="flex flex-col">
      {rows.map((r) => {
        const mine = isSelf(r, userId, groupId);
        const name = rowName(r);
        const breakdown = scoreBreakdown(r, period);
        return (
          <li
            key={rowKey(r)}
            className={cn(
              'flex items-center gap-3 border-b px-1 py-3 last:border-0',
              mine &&
                'rounded-lg border border-brand-green/50 bg-brand-green/20 px-2 shadow-[inset_3px_0_0_0_var(--brand-green)]',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                r.rank <= 3 ? rankChipClass(r.rank) : 'text-sm font-semibold text-muted-foreground',
                mine && r.rank > 3 && 'bg-brand-green text-brand-green-foreground',
              )}
            >
              {r.rank}
            </span>
            <div
              className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold',
                mine && 'bg-brand-green/25 text-brand-green',
              )}
            >
              {initials(name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-sm font-medium', mine && 'font-semibold text-foreground')}>{name}</p>
              {breakdown ? (
                <p className="truncate text-xs text-muted-foreground">{breakdown}</p>
              ) : 'groupName' in r && 'studentId' in r && r.groupName ? (
                <p className="truncate text-xs text-muted-foreground">{r.groupName}</p>
              ) : 'studentId' in r && r.status === 'in_progress' ? (
                <p className="text-xs text-muted-foreground">In progress</p>
              ) : 'memberCount' in r ? (
                <p className="text-xs text-muted-foreground">
                  {r.memberCount} member{r.memberCount === 1 ? '' : 's'}
                </p>
              ) : null}
            </div>
            <p className={cn('shrink-0 text-sm font-semibold', mine ? 'text-brand-green' : 'text-foreground')}>
              {r.score} pts
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function LeaderboardPage() {
  const { user } = useAuth();
  const [kind, setKind] = useState<Kind>('individual');
  const [period, setPeriod] = useState<Period>('daily');

  const dailyPath =
    kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overallPath =
    kind === 'individual' ? '/api/leaderboards/overall/individual' : '/api/leaderboards/overall/group';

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

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)} className="w-full min-w-0 sm:flex-1">
          <TabsList>
            <TabsTrigger value="individual">Individual</TabsTrigger>
            <TabsTrigger value="group">Group</TabsTrigger>
          </TabsList>
        </Tabs>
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
          {selfRow ? <YouBar row={selfRow} period={period} /> : null}
          <Card>
            <CardContent className="pt-4">
              {rows.length === 0 ? (
                <EmptyLeaderboardArena period={period} kind={kind} />
              ) : (
                <>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Full leaderboard
                  </p>
                  <RankList rows={rows} userId={user?.id} groupId={user?.groupId} period={period} />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
