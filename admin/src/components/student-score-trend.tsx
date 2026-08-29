import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { shiftYmd } from '@/lib/format-datetime';

export type StudentScoreTrendDay = {
  ymd: string;
  displayDate: string;
  attendanceScore: number | null;
  reflectionScore: number | null;
  quizScore: number | null;
  activityScore: number | null;
};

type ScoreKey = 'attendanceScore' | 'quizScore' | 'reflectionScore' | 'activityScore';

type ChartPoint = StudentScoreTrendDay & {
  dayNumber: number;
  shortDate: string;
};

const SERIES: { key: ScoreKey; label: string; color: string }[] = [
  { key: 'attendanceScore', label: 'Attendance', color: 'var(--primary)' },
  { key: 'quizScore', label: 'Quiz', color: 'var(--brand-green)' },
  { key: 'reflectionScore', label: 'Reflection', color: 'var(--warning)' },
  { key: 'activityScore', label: 'Activity', color: 'var(--destructive)' },
];

const MIN_DAY_WIDTH = 44;

function dayNumber(fromYmd: string, ymd: string) {
  let n = 1;
  let current = fromYmd;
  while (current < ymd) {
    n += 1;
    current = shiftYmd(current, 1);
  }
  return n;
}

function shortDateLabel(displayDate: string) {
  const parts = displayDate.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0]} ${parts[1]}`;
  return displayDate;
}

function buildChartData(fromYmd: string, days: StudentScoreTrendDay[]): ChartPoint[] {
  return [...days]
    .sort((a, b) => a.ymd.localeCompare(b.ymd))
    .map((day) => ({
      ...day,
      dayNumber: dayNumber(fromYmd, day.ymd),
      shortDate: shortDateLabel(day.displayDate),
    }));
}

function lastDefinedIndex(data: ChartPoint[], key: ScoreKey) {
  for (let i = data.length - 1; i >= 0; i -= 1) {
    if (data[i][key] != null) return i;
  }
  return -1;
}

function TrendLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {SERIES.map((series) => (
        <div key={series.key} className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="h-0.5 w-6 rounded-full" style={{ backgroundColor: series.color }} />
          <span>{series.label}</span>
        </div>
      ))}
    </div>
  );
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
  chartData: ChartPoint[];
}) {
  const point = chartData[payload?.index ?? 0];
  const tx = typeof x === 'number' ? x : Number(x);
  const ty = typeof y === 'number' ? y : Number(y);
  if (!point || Number.isNaN(tx) || Number.isNaN(ty)) return null;
  return (
    <g transform={`translate(${tx},${ty})`}>
      <text dy={10} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>
        Day {point.dayNumber}
      </text>
      <text dy={22} textAnchor="middle" fill="var(--muted-foreground)" fontSize={9}>
        {point.shortDate}
      </text>
    </g>
  );
}

function EndLabel({
  x,
  y,
  value,
  index,
  color,
  lastIndex,
}: {
  x?: string | number;
  y?: string | number;
  value?: string | number | null;
  index?: number;
  color: string;
  lastIndex: number;
}) {
  const tx = typeof x === 'number' ? x : Number(x);
  const ty = typeof y === 'number' ? y : Number(y);
  const numericValue = typeof value === 'number' ? value : Number(value);
  if (index !== lastIndex || value == null || Number.isNaN(numericValue) || Number.isNaN(tx) || Number.isNaN(ty)) {
    return null;
  }
  return (
    <text x={tx + 6} y={ty} fill={color} fontSize={11} fontWeight={600} textAnchor="start">
      {Math.round(numericValue)}
    </text>
  );
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { dataKey?: string; value?: number; color?: string; payload?: ChartPoint }[];
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-medium text-foreground">
        Day {point.dayNumber} · {point.displayDate}
      </p>
      <ul className="space-y-0.5">
        {SERIES.map((series) => {
          const value = point[series.key];
          if (value == null) return null;
          return (
            <li key={series.key} className="flex items-center gap-2 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ backgroundColor: series.color }} />
              <span>{series.label}</span>
              <span className="font-medium tabular-nums text-foreground">{Math.round(value)}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function StudentScoreTrend({ fromYmd, days }: { fromYmd: string; days: StudentScoreTrendDay[] }) {
  if (days.length === 0) return null;

  const chartData = buildChartData(fromYmd, days);
  const lastIndices = Object.fromEntries(
    SERIES.map((series) => [series.key, lastDefinedIndex(chartData, series.key)]),
  ) as Record<ScoreKey, number>;
  const chartWidth = Math.max(chartData.length * MIN_DAY_WIDTH, 320);

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <h3 className="font-display text-base font-semibold text-foreground">Student Score Trend</h3>
        <TrendLegend />
      </div>
      <div className="overflow-x-auto">
        <div style={{ width: chartWidth, minWidth: '100%' }}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData} margin={{ top: 8, right: 40, left: 0, bottom: 28 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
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
                ticks={[0, 20, 40, 60, 80, 100]}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                width={32}
              />
              <Tooltip content={<TrendTooltip />} />
              {SERIES.map((series) => (
                <Line
                  key={series.key}
                  type="monotone"
                  dataKey={series.key}
                  name={series.label}
                  stroke={series.color}
                  strokeWidth={2}
                  dot={{ r: 4, fill: series.color, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  label={(props) => {
                    const { x, y, value, index } = props as {
                      x?: string | number;
                      y?: string | number;
                      value?: string | number | null;
                      index?: number;
                    };
                    return (
                      <EndLabel
                        x={x}
                        y={y}
                        value={value}
                        index={index}
                        color={series.color}
                        lastIndex={lastIndices[series.key]}
                      />
                    );
                  }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
