import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PerformanceRangeFilter } from '@/components/performance-range-filter';
import type { PerformanceRange } from '@/lib/performance-range-types';
import { trendDefaultRange } from '@/lib/performance-range-utils';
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
import { api, ApiError } from '@/lib/api';
import { formatDisplayDate } from '@/lib/format-datetime';
import { useProgramFilter } from '@/hooks/use-program-filter';
import { programFilterQueryKey } from '@/lib/program-filter-utils';
import { filterDateBounds, useProgramWindow } from '@/lib/program-window';
import { isSocketConnected } from '@/lib/socket';

type TrendWeights = {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
};

type TrendDay = {
  ymd: string;
  displayDate: string;
  weekday: string;
  attendanceScore: number;
  reflectionScore: number;
  quizScore: number;
  activityScore: number;
  totalScore: number | null;
  status: string;
  weights: TrendWeights;
  quizApplicable: boolean;
  activityApplicable: boolean;
  reflectionApplicable: boolean;
  attendanceApplicable: boolean;
  activityPending: boolean;
  reflectionPending: boolean;
};

type TrendPayload = {
  from: string;
  to: string;
  groupId: string | null;
  groupName: string | null;
  days: TrendDay[];
};

type GroupOption = { id: string; name: string };

type ScoreKey =
  'attendanceScore' | 'reflectionScore' | 'quizScore' | 'activityScore' | 'totalScore';

const SERIES: { key: ScoreKey; label: string; color: string }[] = [
  { key: 'attendanceScore', label: 'Attendance', color: 'var(--brand-green)' },
  { key: 'reflectionScore', label: 'Reflection', color: '#9333ea' },
  { key: 'quizScore', label: 'Quiz', color: 'var(--warning)' },
  { key: 'activityScore', label: 'Activity', color: 'var(--primary)' },
  { key: 'totalScore', label: 'Total', color: 'var(--foreground)' },
];

const COMPONENT_SERIES = SERIES.filter((series) => series.key !== 'totalScore');
const TOTAL_SERIES = SERIES.find((series) => series.key === 'totalScore')!;
const MIN_DAY_WIDTH = 72;

function trendPath(range: PerformanceRange, groupId: string) {
  const params = new URLSearchParams();
  if (range.preset === 'custom' && range.from && range.to) {
    params.set('from', range.from);
    params.set('to', range.to);
  }
  if (groupId) params.set('groupId', groupId);
  const query = params.toString();
  return `/api/reports/dashboard/daywise-trend${query ? `?${query}` : ''}`;
}

function formatWeight(weight: number) {
  if (Math.abs(weight - 100 / 3) < 1e-9) return '33⅓%';
  return `${Number(weight.toFixed(2))}%`;
}

function metricLabel(value: number, applicable: boolean, pending = false) {
  if (!applicable) return 'N/A';
  if (pending) return 'Pending';
  return `${Math.round(value)}%`;
}

function XAxisTick({
  x,
  y,
  payload,
  chartData,
}: {
  x?: string | number;
  y?: string | number;
  payload?: { index?: number };
  chartData: TrendDay[];
}) {
  const point = chartData[payload?.index ?? 0];
  const tx = typeof x === 'number' ? x : Number(x);
  const ty = typeof y === 'number' ? y : Number(y);
  if (!point || Number.isNaN(tx) || Number.isNaN(ty)) return null;
  return (
    <g transform={`translate(${tx},${ty})`}>
      <text dy={10} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>
        {point.displayDate}
      </text>
      <text dy={22} textAnchor="middle" fill="var(--muted-foreground)" fontSize={9}>
        ({point.weekday.slice(0, 3)})
      </text>
    </g>
  );
}

function dotProps(color: string, radius = 3.5) {
  return {
    r: radius,
    fill: color,
    stroke: 'var(--card)',
    strokeWidth: 1.5,
  };
}

function activeDotProps(color: string) {
  return {
    r: 5,
    fill: color,
    stroke: 'var(--card)',
    strokeWidth: 2,
  };
}

function TrendLegend({
  hiddenSeries,
  onToggle,
}: {
  hiddenSeries: Set<ScoreKey>;
  onToggle: (key: ScoreKey) => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap justify-center gap-x-3 gap-y-1.5">
      {SERIES.map((series) => {
        const hidden = hiddenSeries.has(series.key);
        return (
          <button
            key={series.key}
            type="button"
            onClick={() => onToggle(series.key)}
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs transition-colors hover:bg-muted/60"
            aria-pressed={!hidden}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full transition-opacity"
              style={{ backgroundColor: series.color, opacity: hidden ? 0.35 : 1 }}
            />
            <span className={hidden ? 'text-muted-foreground line-through' : 'text-foreground'}>
              {series.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TrendTooltip({
  active,
  payload,
  groupLabel,
}: {
  active?: boolean;
  payload?: { payload?: TrendDay }[];
  groupLabel: string;
}) {
  if (!active || !payload?.length) return null;
  const day = payload[0]?.payload;
  if (!day) return null;

  const lines = [
    {
      key: 'attendanceScore' as const,
      label: 'Attendance',
      value: day.attendanceScore,
      applicable: day.attendanceApplicable,
    },
    {
      key: 'quizScore' as const,
      label: 'Quiz',
      value: day.quizScore,
      applicable: day.quizApplicable,
    },
    {
      key: 'reflectionScore' as const,
      label: 'Reflection',
      value: day.reflectionScore,
      applicable: day.reflectionApplicable,
      pending: day.reflectionPending,
    },
    {
      key: 'activityScore' as const,
      label: 'Activity',
      value: day.activityScore,
      applicable: day.activityApplicable,
      pending: day.activityPending,
    },
  ];

  const seriesColor = (key: ScoreKey) =>
    SERIES.find((series) => series.key === key)?.color ?? 'var(--foreground)';

  return (
    <div className="min-w-52 rounded-lg border bg-card/95 px-3 py-2.5 text-sm shadow-lg backdrop-blur-sm">
      <p className="font-medium text-foreground">
        {day.displayDate} ({day.weekday})
      </p>
      <p className="mb-2.5 text-xs text-muted-foreground">{groupLabel}</p>
      <ul className="space-y-1.5">
        {lines.map((line) => (
          <li key={line.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2 text-muted-foreground">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: seriesColor(line.key) }}
              />
              {line.label}
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {metricLabel(line.value, line.applicable, line.pending)}
            </span>
          </li>
        ))}
        <li className="flex items-center justify-between gap-4 border-t border-border/80 pt-1.5 font-medium text-foreground">
          <span className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: seriesColor('totalScore') }}
            />
            Daily Performance
          </span>
          <span className="tabular-nums">
            {day.totalScore == null ? 'Pending' : `${Math.round(day.totalScore)}%`}
          </span>
        </li>
      </ul>
      <div className="mt-2 border-t pt-2 text-xs text-muted-foreground">
        <p className="mb-1 font-medium text-foreground">Weightage</p>
        <p>
          Quiz {formatWeight(day.weights.quiz)} · Attendance {formatWeight(day.weights.attendance)}{' '}
          · Activity {formatWeight(day.weights.activity)} · Reflection{' '}
          {formatWeight(day.weights.reflection)}
        </p>
      </div>
    </div>
  );
}

export function DaywisePerformanceTrend() {
  const [range, setRange] = useState<PerformanceRange>(trendDefaultRange);
  const [groupId, setGroupId] = useState('');
  const [hiddenSeries, setHiddenSeries] = useState<Set<ScoreKey>>(new Set());
  const { filter } = useProgramFilter();
  const filterKey = programFilterQueryKey(filter);
  const windowQ = useProgramWindow();
  const bounds = filterDateBounds(windowQ.data);
  const reportsReady = windowQ.isSuccess && bounds.hasReportableDays;

  const groupsQuery = useQuery({
    queryKey: ['dashboard-trend-groups', filterKey],
    queryFn: () => api<{ groups: GroupOption[] }>('/api/groups/'),
    enabled: Boolean(filter?.courseIds.length),
  });

  const trendQuery = useQuery({
    queryKey: ['dashboard-daywise-trend', filterKey, range.preset, range.from, range.to, groupId],
    queryFn: () => api<TrendPayload>(trendPath(range, groupId), { skipGlobalLoading: true }),
    enabled: reportsReady,
    refetchInterval: reportsReady ? () => (isSocketConnected() ? 60_000 : 30_000) : false,
  });

  const data = trendQuery.data;
  const groups = groupsQuery.data?.groups ?? [];
  const chartData = useMemo(() => data?.days ?? [], [data?.days]);
  const chartWidth = Math.max(chartData.length * MIN_DAY_WIDTH, 480);
  const scopeLabel = data?.groupName ?? 'All Groups';
  const title = `Day-wise Trend (${scopeLabel})`;

  function toggleSeries(key: ScoreKey) {
    setHiddenSeries((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <Card className="lift-card">
      <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <CardTitle>{title}</CardTitle>
          <p className="text-xs text-muted-foreground">
            Daily performance metrics for reportable days. Newest day is on the left.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
          <PerformanceRangeFilter
            value={range}
            onApply={setRange}
            title="Trend range"
            resetRange={() => trendDefaultRange()}
            clampOnWindowChange={false}
          />
          <Select
            value={groupId || 'all'}
            onValueChange={(value) => setGroupId(value === 'all' ? '' : value)}
          >
            <SelectTrigger className="w-full sm:w-44">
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
        </div>
      </CardHeader>
      <CardContent>
        {windowQ.isSuccess && !bounds.hasReportableDays ? (
          <p className="text-sm text-muted-foreground">
            {windowQ.data?.start
              ? `Program starts on ${formatDisplayDate(windowQ.data.start)}. Trend charts will be available from that day.`
              : 'No reportable days in the current program window.'}
          </p>
        ) : null}
        {trendQuery.isPending && !data ? <Skeleton className="h-72" /> : null}
        {trendQuery.isError && !data ? (
          <p className="text-sm text-destructive">
            {trendQuery.error instanceof ApiError
              ? trendQuery.error.message
              : 'Could not load day-wise trend.'}
          </p>
        ) : null}
        {data && chartData.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reportable days in this range.</p>
        ) : null}
        {data && chartData.length > 0 ? (
          <div className="overflow-x-auto">
            <TrendLegend hiddenSeries={hiddenSeries} onToggle={toggleSeries} />
            <div style={{ width: chartWidth, minWidth: '100%' }}>
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 28 }}>
                  <CartesianGrid
                    stroke="var(--border)"
                    strokeDasharray="4 4"
                    vertical={false}
                    strokeOpacity={0.6}
                  />
                  <XAxis
                    dataKey="ymd"
                    tickLine={false}
                    axisLine={false}
                    interval={0}
                    tick={(props) => <XAxisTick {...props} chartData={chartData} />}
                    height={48}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                    tickFormatter={(value) => `${value}`}
                    width={32}
                  />
                  <Tooltip
                    content={<TrendTooltip groupLabel={scopeLabel} />}
                    cursor={{ stroke: 'var(--border)', strokeWidth: 1, strokeDasharray: '4 4' }}
                  />
                  {COMPONENT_SERIES.map((series) =>
                    hiddenSeries.has(series.key) ? null : (
                      <Line
                        key={series.key}
                        type="monotone"
                        dataKey={series.key}
                        name={series.label}
                        stroke={series.color}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        dot={dotProps(series.color)}
                        activeDot={activeDotProps(series.color)}
                        connectNulls
                        animationDuration={500}
                      />
                    ),
                  )}
                  {!hiddenSeries.has(TOTAL_SERIES.key) ? (
                    <Line
                      key={TOTAL_SERIES.key}
                      type="monotone"
                      dataKey={TOTAL_SERIES.key}
                      name={TOTAL_SERIES.label}
                      stroke={TOTAL_SERIES.color}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeOpacity={0.85}
                      dot={dotProps(TOTAL_SERIES.color, 4)}
                      activeDot={activeDotProps(TOTAL_SERIES.color)}
                      connectNulls={false}
                      animationDuration={500}
                    />
                  ) : null}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
