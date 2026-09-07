import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PerformanceRangeFilter } from '@/components/performance-range-filter';
import type { PerformanceRange } from '@/lib/performance-range-types';
import { calendarLast7Range } from '@/lib/performance-range-utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { programFilterQueryKey } from '@/lib/program-filter-utils';
import { clampRange, filterDateBounds, useProgramWindow } from '@/lib/program-window';
import { isSocketConnected } from '@/lib/socket';
import { cn } from '@/lib/utils';

type HeatmapWeights = {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
};

type HeatmapComponents = {
  quiz: number | null;
  attendance: number | null;
  activity: number | null;
  reflection: number | null;
};

type HeatmapCell = {
  ymd: string;
  dailyScore: number | null;
  activityApplicable: boolean;
  components: HeatmapComponents;
  weights: HeatmapWeights;
};

type HeatmapDay = {
  ymd: string;
  offsetLabel: string;
  displayDate: string;
  activityApplicable: boolean;
};

type HeatmapGroup = {
  groupId: string;
  groupName: string;
  overall: number | null;
  cells: HeatmapCell[];
};

type HeatmapPayload = {
  from: string;
  to: string;
  days: HeatmapDay[];
  groups: HeatmapGroup[];
};

type Breakdown = {
  groupName: string;
  day: HeatmapDay;
  cell: HeatmapCell;
};

function shortDayLabel(ymd: string) {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

function formatWeight(weight: number) {
  if (Math.abs(weight - 100 / 3) < 1e-9) return '33⅓%';
  const rounded = Number(weight.toFixed(2));
  return `${rounded}%`;
}

function formatPct(value: number) {
  return `${value.toFixed(1)}%`;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function contribution(score: number, weight: number) {
  return round1((score * weight) / 100);
}

function cellTone(score: number | null) {
  if (score == null) return 'bg-muted text-muted-foreground';
  if (score >= 70) return 'bg-brand-green/25 text-brand-green';
  if (score >= 50) return 'bg-warning-muted text-warning-muted-foreground';
  return 'bg-destructive/15 text-destructive';
}

function BreakdownDialog({
  breakdown,
  onClose,
}: {
  breakdown: Breakdown | null;
  onClose: () => void;
}) {
  const cell = breakdown?.cell;
  const lines = cell
    ? [
        { key: 'quiz', label: 'Quiz', score: cell.components.quiz, weight: cell.weights.quiz },
        {
          key: 'attendance',
          label: 'Attendance',
          score: cell.components.attendance,
          weight: cell.weights.attendance,
        },
        {
          key: 'activity',
          label: 'Activity',
          score: cell.components.activity,
          weight: cell.weights.activity,
        },
        {
          key: 'reflection',
          label: 'Reflection',
          score: cell.components.reflection,
          weight: cell.weights.reflection,
        },
      ]
    : [];

  function scoreLabel(line: (typeof lines)[number]) {
    if (line.score != null) return formatPct(line.score);
    if (line.key === 'activity' && cell?.activityApplicable) return 'Pending';
    return 'N/A';
  }

  function pointsLabel(line: (typeof lines)[number]) {
    if (line.score == null)
      return line.key === 'activity' && cell?.activityApplicable ? 'Pending' : 'N/A';
    return `${contribution(line.score, line.weight).toFixed(1)} pts`;
  }

  return (
    <Dialog open={breakdown != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {breakdown
              ? `${breakdown.groupName} · ${shortDayLabel(breakdown.day.ymd)}`
              : 'Breakdown'}
          </DialogTitle>
          <DialogDescription>
            {breakdown
              ? breakdown.day.activityApplicable
                ? 'Activity day'
                : 'Component scores for this day'
              : ''}
          </DialogDescription>
        </DialogHeader>
        {cell ? (
          <div className="flex flex-col gap-2 text-sm">
            {lines.map((line) => (
              <div
                key={line.key}
                className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2"
              >
                <div>
                  <p className="font-medium">{line.label}</p>
                  <p className="text-xs text-muted-foreground">
                    Weight {formatWeight(line.weight)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-medium">{scoreLabel(line)}</p>
                  <p className="text-xs text-muted-foreground">{pointsLabel(line)}</p>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between px-1 pt-1 font-medium">
              <span>Daily total</span>
              <span>{cell.dailyScore == null ? 'Pending' : formatPct(cell.dailyScore)}</span>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function GroupPerformanceHeatmap() {
  const [range, setRange] = useState<PerformanceRange>(() => calendarLast7Range());
  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const { filter } = useProgramFilter();
  const filterKey = programFilterQueryKey(filter);
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const reportsReady = windowQ.isSuccess && bounds.hasReportableDays;
  const multiDayRange = range.from !== range.to;

  // PerformanceRangeFilter clamps last7 when the window arrives; do not fetch
  // until the active range is inside program bounds (avoids a 400 race).
  const rangeInBounds = useMemo(() => {
    if (!windowQ.data || !range.from || !range.to) return true;
    const clamped = clampRange(range.from, range.to, windowQ.data);
    return clamped.from === range.from && clamped.to === range.to;
  }, [windowQ.data, range.from, range.to]);

  const q = useQuery({
    queryKey: ['dashboard-group-performance', filterKey, range.from, range.to],
    queryFn: () =>
      api<HeatmapPayload>(
        `/api/reports/dashboard/group-performance?from=${range.from}&to=${range.to}`,
        { skipGlobalLoading: true },
      ),
    enabled: reportsReady && multiDayRange && rangeInBounds,
    refetchInterval:
      reportsReady && multiDayRange && rangeInBounds
        ? () => (isSocketConnected() ? 60_000 : 30_000)
        : false,
  });

  const data = q.data;

  return (
    <Card className="lift-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Day-wise Group Performance</CardTitle>
          <p className="text-xs text-muted-foreground">
            Live scores for the selected range. Newest day is on the left.
          </p>
        </div>
        <PerformanceRangeFilter
          value={range}
          onApply={setRange}
          title="Heatmap range"
          resetRange={calendarLast7Range}
        />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-brand-green/60" /> Good ≥ 70%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-warning-muted" /> Caution 50–69.9%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-destructive/40" /> Lagging &lt; 50%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-muted" /> Blank — N/A or Pending
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="flex size-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-semibold text-info">
              A
            </span>
            Activity day
          </span>
        </div>

        {windowQ.isSuccess && !bounds.hasReportableDays ? (
          <p className="text-sm text-muted-foreground">
            {windowQ.data?.start
              ? `Program starts on ${formatDisplayDate(windowQ.data.start)}. Heatmap will be available from that day.`
              : 'No reportable days in the current program window.'}
          </p>
        ) : null}

        {reportsReady && !multiDayRange ? (
          <p className="text-sm text-muted-foreground">
            Select at least two days to view group performance.
          </p>
        ) : null}

        {q.isPending && !data ? <Skeleton className="h-48" /> : null}
        {q.isError && !data ? (
          <p className="text-sm text-destructive">
            {q.error instanceof Error ? q.error.message : 'Could not load group performance.'}
          </p>
        ) : null}
        {data && data.groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active groups.</p>
        ) : null}

        {data && data.groups.length > 0 ? (
          <Table className="min-w-max border-separate border-spacing-0">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="sticky left-0 z-20 min-w-36 bg-card">Group</TableHead>
                {data.days.map((day) => (
                  <TableHead key={day.ymd} className="min-w-18 px-1 text-center">
                    <div className="inline-flex items-center justify-center gap-1 text-foreground">
                      <span>{shortDayLabel(day.ymd)}</span>
                      {day.activityApplicable ? (
                        <span className="flex size-4 items-center justify-center rounded-full bg-info/20 text-[10px] font-semibold text-info">
                          A
                        </span>
                      ) : null}
                    </div>
                  </TableHead>
                ))}
                <TableHead className="sticky right-0 z-20 min-w-24 bg-card text-center">
                  Overall (Avg.)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.groups.map((group) => (
                <TableRow key={group.groupId} className="hover:bg-transparent">
                  <TableCell className="sticky left-0 z-10 bg-card font-medium">
                    {group.groupName}
                  </TableCell>
                  {group.cells.map((cell, index) => {
                    const day = data.days[index];
                    const clickable = Boolean(day);
                    return (
                      <TableCell key={cell.ymd} className="p-1 text-center">
                        <button
                          type="button"
                          disabled={!clickable}
                          onClick={() => {
                            if (!clickable || !day) return;
                            setBreakdown({ groupName: group.groupName, day, cell });
                          }}
                          className={cn(
                            'relative mx-auto flex h-11 w-full min-w-16 items-center justify-center rounded-md text-sm font-semibold',
                            cellTone(cell.dailyScore),
                            clickable
                              ? 'cursor-pointer hover:ring-2 hover:ring-ring/40'
                              : 'cursor-default',
                          )}
                        >
                          {cell.dailyScore == null ? '' : cell.dailyScore.toFixed(1)}
                          {cell.activityApplicable ? (
                            <span className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-info/25 text-[8px] font-bold text-info">
                              A
                            </span>
                          ) : null}
                        </button>
                      </TableCell>
                    );
                  })}
                  <TableCell className={cn('sticky right-0 z-10 p-1 text-center', 'bg-card')}>
                    <div
                      className={cn(
                        'mx-auto flex h-11 w-full min-w-20 items-center justify-center rounded-md text-sm font-semibold',
                        cellTone(group.overall),
                      )}
                    >
                      {group.overall == null ? '' : group.overall.toFixed(1)}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </CardContent>
      <BreakdownDialog breakdown={breakdown} onClose={() => setBreakdown(null)} />
    </Card>
  );
}
