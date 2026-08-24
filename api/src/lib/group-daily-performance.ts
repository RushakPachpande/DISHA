import { filterDateBounds, resolveDashboardRange } from './dashboard-reports.js';
import { AppError } from './errors.js';
import { istDateOnly, istDisplayDate, shiftYmd } from './ist-date.js';
import { loadProgramWindow } from './settings.js';
import { heatmapStoreRows } from './daily-score-engine.js';

export interface HeatmapWeights {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
}

export interface HeatmapComponents {
  quiz: number | null;
  attendance: number | null;
  activity: number | null;
  reflection: number | null;
}

export interface HeatmapDay {
  ymd: string;
  offsetLabel: string;
  displayDate: string;
  activityApplicable: boolean;
}

export interface HeatmapCell {
  ymd: string;
  dailyScore: number | null;
  activityApplicable: boolean;
  components: HeatmapComponents;
  weights: HeatmapWeights;
}

export interface HeatmapGroupRow {
  groupId: string;
  groupName: string;
  overall: number | null;
  cells: HeatmapCell[];
}

export interface GroupDailyPerformancePayload {
  from: string;
  to: string;
  days: HeatmapDay[];
  groups: HeatmapGroupRow[];
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function mean(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

function ymdKey(value: Date) {
  return value.toISOString().slice(0, 10);
}

function offsetLabel(offset: number) {
  return offset === 0 ? 'D0' : `D-${offset}`;
}

function isSundayYmd(ymd: string) {
  return istDateOnly(ymd).getUTCDay() === 0;
}

export function heatmapDayList(from: string, to: string): HeatmapDay[] {
  const days: HeatmapDay[] = [];
  let ymd = to;
  let offset = 0;
  while (ymd >= from) {
    if (!isSundayYmd(ymd)) {
      days.push({
        ymd,
        offsetLabel: offsetLabel(offset),
        displayDate: istDisplayDate(istDateOnly(ymd)),
        activityApplicable: false,
      });
      offset += 1;
    }
    if (ymd === from) break;
    ymd = shiftYmd(ymd, -1);
  }
  return days;
}

export async function parseHeatmapRange(query: Record<string, unknown>) {
  if (query.from == null || query.from === '' || query.to == null || query.to === '') {
    throw new AppError(400, 'from and to are required');
  }
  const range = await resolveDashboardRange(query);
  if (range.error) throw new AppError(400, range.error);
  if (!range.from || !range.to) throw new AppError(400, 'from and to are required');
  const start = istDateOnly(range.from).getTime();
  const end = istDateOnly(range.to).getTime();
  const days = Math.round((end - start) / 86_400_000) + 1;
  if (days < 2) {
    const window = await loadProgramWindow();
    const bounds = filterDateBounds(window);
    const windowDays = Math.round((istDateOnly(bounds.maxTo).getTime() - istDateOnly(bounds.minFrom).getTime()) / 86_400_000) + 1;
    if (windowDays >= 2) throw new AppError(400, 'Select at least two days');
  }
  return { from: range.from, to: range.to };
}

function overallMean(cells: HeatmapCell[]) {
  const scores = cells.map((cell) => cell.dailyScore).filter((value): value is number => value != null);
  if (scores.length === 0) return null;
  return round1(mean(scores));
}

function latestDaily(cells: HeatmapCell[]) {
  for (const cell of cells) {
    if (cell.dailyScore != null) return cell.dailyScore;
  }
  return -1;
}

function compareRows(a: HeatmapGroupRow, b: HeatmapGroupRow) {
  const aOverall = a.overall ?? -1;
  const bOverall = b.overall ?? -1;
  if (bOverall !== aOverall) return bOverall - aOverall;
  const byLatest = latestDaily(b.cells) - latestDaily(a.cells);
  if (byLatest !== 0) return byLatest;
  return a.groupName.localeCompare(b.groupName);
}

export async function loadGroupDailyPerformance(from: string, to: string): Promise<GroupDailyPerformancePayload> {
  const days = heatmapDayList(from, to);
  const stored = await heatmapStoreRows(from, to);
  const daySet = new Set(days.map((day) => day.ymd));
  const byGroup = new Map<string, { groupName: string; byDay: Map<string, (typeof stored)[number]> }>();
  for (const row of stored) {
    const ymd = row.date.toISOString().slice(0, 10);
    if (!daySet.has(ymd)) continue;
    const day = days.find((item) => item.ymd === ymd);
    if (day) day.activityApplicable = day.activityApplicable || row.activityApplicable;
    const current = byGroup.get(row.groupId) ?? { groupName: row.group.name, byDay: new Map() };
    current.byDay.set(ymd, row);
    byGroup.set(row.groupId, current);
  }
  const groups: HeatmapGroupRow[] = [...byGroup.entries()].map(([groupId, group]) => {
    const cells: HeatmapCell[] = days.map((day) => {
      const row = group.byDay.get(day.ymd);
      if (!row) {
        return {
          ymd: day.ymd,
          dailyScore: null,
          activityApplicable: day.activityApplicable,
          components: { quiz: null, attendance: null, activity: null, reflection: null },
          weights: { quiz: 0, attendance: 0, activity: 0, reflection: 0 },
        };
      }
      return {
        ymd: day.ymd,
        dailyScore: row.dailyScore,
        activityApplicable: row.activityApplicable,
        components: {
          quiz: row.quizScore,
          attendance: row.attendanceScore,
          activity: row.activityScore,
          reflection: row.reflectionScore,
        },
        weights: {
          quiz: row.quizWeight,
          attendance: row.attendanceWeight,
          activity: row.activityWeight,
          reflection: row.reflectionWeight,
        },
      };
    });
    return { groupId, groupName: group.groupName, overall: overallMean(cells), cells };
  });
  groups.sort(compareRows);
  return { from, to, days, groups };
}
