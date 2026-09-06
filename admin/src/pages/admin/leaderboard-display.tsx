import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { BrandMark } from '@/components/brand';
import { RankHighlights } from '@/components/rank-highlights';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, ApiError } from '@/lib/api';
import { groupHighlight, individualHighlight, pickHighlights } from '@/lib/leaderboard-highlights';
import type {
  LeaderboardDisplayKind,
  LeaderboardDisplayPeriod,
} from '@/lib/leaderboard-display-window';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';
import { isSocketConnected } from '@/lib/socket';

type IndividualRow = {
  studentId: string;
  fullName: string;
  groupName: string | null;
  score: number;
  total?: number;
  percentage?: number | null;
  attempted: boolean;
  rank: number;
};

type GroupRow = {
  groupId: string;
  groupName: string;
  score: number;
  total?: number;
  percentage?: number | null;
  attempted?: boolean;
  rank: number;
};

type Board = {
  pending: boolean;
  reason?: string;
  quizId?: string;
  quizName?: string;
  quizCount?: number;
  rows: IndividualRow[] | GroupRow[];
};

type QuizOption = { id: string; name: string; scheduledDate: string; status: string };

function isForbidden(err: unknown) {
  return err instanceof ApiError && err.status === 403;
}

function parseKind(value: string | null): LeaderboardDisplayKind {
  return value === 'group' ? 'group' : 'individual';
}

function parsePeriod(value: string | null): LeaderboardDisplayPeriod {
  return value === 'overall' ? 'overall' : 'daily';
}

function pendingCopy(reason?: string) {
  if (reason === 'no_quiz') return 'No quiz is scheduled yet.';
  return 'Leaderboard is not available.';
}

function boardPath(kind: LeaderboardDisplayKind, period: LeaderboardDisplayPeriod, quizId: string) {
  const daily =
    kind === 'individual' ? '/api/leaderboards/daily/individual' : '/api/leaderboards/daily/group';
  const overall =
    kind === 'individual'
      ? '/api/leaderboards/overall/individual'
      : '/api/leaderboards/overall/group';
  if (period !== 'daily') return overall;
  const resolved = !quizId || quizId === 'auto' ? 'all' : quizId;
  return `${daily}?quizId=${encodeURIComponent(resolved)}`;
}

function useForcedLightTheme() {
  const { theme } = useTheme();
  useEffect(() => {
    const root = document.documentElement;
    const previousScheme = root.style.colorScheme;
    const syncLight = () => {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    };
    syncLight();
    const observer = new MutationObserver(syncLight);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => {
      observer.disconnect();
      root.classList.toggle('dark', theme === 'dark');
      root.style.colorScheme = theme === 'dark' ? 'dark' : previousScheme;
    };
  }, [theme]);
}

export function LeaderboardDisplayPage() {
  useForcedLightTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const kind = parseKind(searchParams.get('kind'));
  const period = parsePeriod(searchParams.get('period'));
  const quizId = searchParams.get('quizId') ?? '';

  function patchParams(next: {
    kind?: LeaderboardDisplayKind;
    period?: LeaderboardDisplayPeriod;
    quizId?: string;
  }) {
    const params = new URLSearchParams(searchParams);
    if (next.kind) params.set('kind', next.kind);
    if (next.period) params.set('period', next.period);
    if (next.quizId !== undefined) {
      params.set('quizId', next.quizId === 'auto' || !next.quizId ? 'all' : next.quizId);
    }
    setSearchParams(params, { replace: true });
  }

  function exitDisplay() {
    if (window.opener) {
      window.close();
      return;
    }
    navigate('/admin/leaderboards');
  }

  const quizzes = useQuery({
    queryKey: ['admin-quizzes-list'],
    queryFn: () => api<{ quizzes: QuizOption[] }>('/api/quizzes'),
  });

  const boardQuery = useQuery({
    queryKey: ['admin-lb-display', kind, period, quizId],
    queryFn: () => api<Board>(boardPath(kind, period, quizId), { skipGlobalLoading: true }),
    retry: (count, err) => !isForbidden(err) && count < 1,
    refetchInterval: () => (isSocketConnected() ? 60_000 : 15_000),
  });

  const board = boardQuery.data;
  const rows = useMemo(() => board?.rows ?? [], [board?.rows]);
  const highlights = useMemo(() => {
    if (kind === 'individual') {
      return pickHighlights(rows as IndividualRow[], individualHighlight);
    }
    return pickHighlights(rows as GroupRow[], groupHighlight);
  }, [kind, rows]);

  const title = period === 'overall' ? 'Overall standings' : (board?.quizName ?? 'Daily quiz');
  const emptyLabel = period === 'daily' ? 'No attempts yet for this quiz.' : 'No rankings yet.';

  return (
    <div className="hero-mesh fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden text-foreground">
      <header className="relative flex shrink-0 flex-col items-center px-4 pt-4 pb-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="absolute top-3 right-3 text-muted-foreground"
          onClick={exitDisplay}
        >
          <X data-icon="inline-start" />
          Exit
        </Button>
        <BrandMark variant="header" subtitle="Hall rankings" className="md:flex-row md:gap-3" />
        <p className="font-display mt-3 text-center text-2xl font-bold tracking-tight md:text-3xl">
          {title}
        </p>
        <div className="mt-4 flex w-full max-w-5xl flex-wrap items-center justify-center gap-2">
          <Tabs value={kind} onValueChange={(value) => patchParams({ kind: parseKind(value) })}>
            <TabsList className="w-auto">
              <TabsTrigger className="h-11 min-w-28 flex-none text-base" value="individual">
                Individual
              </TabsTrigger>
              <TabsTrigger className="h-11 min-w-28 flex-none text-base" value="group">
                Group
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Tabs
            value={period}
            onValueChange={(value) => patchParams({ period: parsePeriod(value) })}
          >
            <TabsList className="w-auto">
              <TabsTrigger className="h-11 min-w-28 flex-none text-base" value="daily">
                This quiz
              </TabsTrigger>
              <TabsTrigger className="h-11 min-w-28 flex-none text-base" value="overall">
                Overall
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {period === 'daily' ? (
            <Select
              value={quizId || 'all'}
              onValueChange={(value) => patchParams({ quizId: value })}
            >
              <SelectTrigger className={cn('h-11 w-full max-w-xs text-base sm:w-72')}>
                <SelectValue placeholder="Quiz" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">All quizzes</SelectItem>
                  {(quizzes.data?.quizzes ?? []).map((quiz) => (
                    <SelectItem key={quiz.id} value={quiz.id}>
                      {quiz.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-6 md:px-8">
        {boardQuery.isPending ? (
          <Skeleton className="mx-auto h-80 max-w-4xl" />
        ) : boardQuery.isError ? (
          <Alert
            variant={isForbidden(boardQuery.error) ? 'warning' : 'destructive'}
            className="mx-auto max-w-xl"
          >
            <AlertDescription>
              {isForbidden(boardQuery.error)
                ? 'This leaderboard is not visible yet.'
                : boardQuery.error instanceof Error
                  ? boardQuery.error.message
                  : 'Could not load the leaderboard.'}
            </AlertDescription>
          </Alert>
        ) : (
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
            {board?.pending ? (
              <Alert variant="warning">
                <AlertDescription>{pendingCopy(board.reason)}</AlertDescription>
              </Alert>
            ) : null}
            <RankHighlights
              key={`${kind}-${period}-${quizId}`}
              kind={kind}
              top={highlights.top}
              bottom={highlights.bottom}
              size="hall"
              emptyLabel={emptyLabel}
            />
          </div>
        )}
      </div>
    </div>
  );
}
