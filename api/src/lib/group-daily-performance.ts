import { prisma } from './prisma.js';
import { ensureGroupDailyScoresForDates } from './daily-score-engine.js';
import { ymdFromDate } from './daily-group-score.js';
import {
  filterDateBounds,
  inclusiveDbBounds,
  normalizeCourseIds,
  resolveDashboardRange,
} from './dashboard-reports.js';
import { AppError } from './errors.js';
import { istDateOnly, istDisplayDate, shiftYmd } from './ist-date.js';
import { loadUnionProgramWindow } from './settings.js';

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

export async function parseHeatmapRange(
  query: Record<string, unknown>,
  courseIdOrIds: string | string[],
) {
  if (query.from == null || query.from === '' || query.to == null || query.to === '') {
    throw new AppError(400, 'from and to are required');
  }
  const courseIds = normalizeCourseIds(courseIdOrIds);
  const range = await resolveDashboardRange(query, courseIds);
  if (range.error) throw new AppError(400, range.error);
  if (!range.from || !range.to) throw new AppError(400, 'from and to are required');
  const start = istDateOnly(range.from).getTime();
  const end = istDateOnly(range.to).getTime();
  const days = Math.round((end - start) / 86_400_000) + 1;
  if (days < 2) {
    const window = await loadUnionProgramWindow(courseIds);
    const bounds = filterDateBounds(window);
    const windowDays =
      Math.round(
        (istDateOnly(bounds.maxTo).getTime() - istDateOnly(bounds.minFrom).getTime()) / 86_400_000,
      ) + 1;
    if (windowDays >= 2) throw new AppError(400, 'Select at least two days');
  }
  return { from: range.from, to: range.to };
}

function overallMean(cells: HeatmapCell[]) {
  const scores = cells
    .map((cell) => cell.dailyScore)
    .filter((value): value is number => value != null);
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

const emptyWeights = (): HeatmapWeights => ({ quiz: 0, attendance: 0, activity: 0, reflection: 0 });

export async function loadGroupDailyPerformance(
  from: string,
  to: string,
  courseIdOrIds: string | string[],
): Promise<GroupDailyPerformancePayload> {
  const courseIds = normalizeCourseIds(courseIdOrIds);
  const courseFilter = courseIds.length === 1 ? courseIds[0]! : { in: courseIds };
  const days = heatmapDayList(from, to);
  const ymds = days.map((day) => day.ymd);
  if (ymds.length > 0) {
    await Promise.all(courseIds.map((courseId) => ensureGroupDailyScoresForDates(ymds, courseId)));
  }

  const bounds = inclusiveDbBounds(from, to);
  const [groups, performances] = await Promise.all([
    prisma.group.findMany({
      where: { active: true, courseId: courseFilter },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.groupDailyPerformance.findMany({
      where: {
        date: { gte: bounds.start, lt: bounds.end },
        group: { courseId: courseFilter },
      },
      select: {
        groupId: true,
        date: true,
        dailyScore: true,
        quizScore: true,
        attendanceScore: true,
        activityScore: true,
        reflectionScore: true,
        quizWeight: true,
        attendanceWeight: true,
        activityWeight: true,
        reflectionWeight: true,
        activityApplicable: true,
        attendanceApplicable: true,
      },
    }),
  ]);

  const perfByGroupDay = new Map<string, (typeof performances)[number]>();
  for (const row of performances) {
    perfByGroupDay.set(`${row.groupId}:${ymdFromDate(row.date)}`, row);
  }

  for (const day of days) {
    day.activityApplicable = performances.some(
      (row) => ymdFromDate(row.date) === day.ymd && row.activityApplicable,
    );
  }

  const rows: HeatmapGroupRow[] = groups.map((group) => {
    const cells = days.map((day) => {
      const perf = perfByGroupDay.get(`${group.id}:${day.ymd}`);
      if (!perf?.attendanceApplicable) {
        return {
          ymd: day.ymd,
          dailyScore: null,
          activityApplicable: day.activityApplicable,
          components: { quiz: null, attendance: null, activity: null, reflection: null },
          weights: emptyWeights(),
        };
      }
      return {
        ymd: day.ymd,
        dailyScore: perf.dailyScore,
        activityApplicable: perf.activityApplicable,
        components: {
          quiz: perf.quizScore,
          attendance: perf.attendanceScore,
          activity: perf.activityScore,
          reflection: perf.reflectionScore,
        },
        weights: {
          quiz: perf.quizWeight,
          attendance: perf.attendanceWeight,
          activity: perf.activityWeight,
          reflection: perf.reflectionWeight,
        },
      };
    });
    return {
      groupId: group.id,
      groupName: group.name,
      overall: overallMean(cells),
      cells,
    };
  });

  rows.sort(compareRows);
  return { from, to, days, groups: rows };
}
