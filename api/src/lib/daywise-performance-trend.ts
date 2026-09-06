import type { DailyScoreStatus } from '../generated/prisma/client.js';
import {
  ensureGroupDailyScoresForDates,
  listReportableYmdsForCourses,
} from './daily-score-engine.js';
import { round1, ymdFromDate } from './daily-group-score.js';
import { normalizeCourseIds } from './dashboard-reports.js';
import { AppError } from './errors.js';
import { parseHeatmapRange } from './group-daily-performance.js';
import { istDateOnly, istDisplayDate, istYmd, shiftYmd } from './ist-date.js';
import { prisma } from './prisma.js';

export interface TrendWeights {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
}

export interface DaywiseTrendDay {
  ymd: string;
  displayDate: string;
  weekday: string;
  attendanceScore: number;
  reflectionScore: number;
  quizScore: number;
  activityScore: number;
  totalScore: number | null;
  status: DailyScoreStatus;
  weights: TrendWeights;
  quizApplicable: boolean;
  activityApplicable: boolean;
  reflectionApplicable: boolean;
  attendanceApplicable: boolean;
  activityPending: boolean;
  reflectionPending: boolean;
}

export interface DaywiseTrendPayload {
  from: string;
  to: string;
  groupId: string | null;
  groupName: string | null;
  days: DaywiseTrendDay[];
}

type GroupRow = {
  memberCount: number;
  quizScore: number | null;
  attendanceScore: number | null;
  activityScore: number | null;
  reflectionScore: number | null;
  dailyScore: number | null;
  status: DailyScoreStatus;
  quizWeight: number;
  attendanceWeight: number;
  activityWeight: number;
  reflectionWeight: number;
  quizApplicable: boolean;
  activityApplicable: boolean;
  reflectionApplicable: boolean;
  attendanceApplicable: boolean;
  activityPending: boolean;
  reflectionPending: boolean;
};

function isSundayYmd(ymd: string) {
  return istDateOnly(ymd).getUTCDay() === 0;
}

function weekdayLong(ymd: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(
    istDateOnly(ymd),
  );
}

function displayDay(ymd: string) {
  return istDisplayDate(istDateOnly(ymd));
}

function emptyWeights(): TrendWeights {
  return { quiz: 0, attendance: 0, activity: 0, reflection: 0 };
}

function rowWeights(row: GroupRow): TrendWeights {
  return {
    quiz: row.quizWeight,
    attendance: row.attendanceWeight,
    activity: row.activityWeight,
    reflection: row.reflectionWeight,
  };
}

function componentScore(
  row: GroupRow,
  kind: 'attendance' | 'reflection' | 'quiz' | 'activity',
): number {
  if (kind === 'attendance') {
    if (!row.attendanceApplicable) return 0;
    return round1(row.attendanceScore ?? 0);
  }
  if (kind === 'reflection') {
    if (!row.reflectionApplicable) return 0;
    return round1(row.reflectionScore ?? 0);
  }
  if (kind === 'quiz') {
    if (!row.quizApplicable) return 0;
    return round1(row.quizScore ?? 0);
  }
  if (!row.activityApplicable || row.activityPending) return 0;
  return round1(row.activityScore ?? 0);
}

function rowTotalScore(row: GroupRow): number | null {
  if (row.activityApplicable && row.activityPending) return null;
  if (row.dailyScore != null) return round1(row.dailyScore);
  return null;
}

function weightedMean(
  rows: GroupRow[],
  pick: (row: GroupRow) => number | null,
  eligible: (row: GroupRow) => boolean,
): number {
  let weighted = 0;
  let totalMembers = 0;
  for (const row of rows) {
    if (!eligible(row)) continue;
    const value = pick(row);
    weighted += (value ?? 0) * row.memberCount;
    totalMembers += row.memberCount;
  }
  if (totalMembers === 0) return 0;
  return round1(weighted / totalMembers);
}

function weightedTotalMean(rows: GroupRow[]): number | null {
  let weighted = 0;
  let totalMembers = 0;
  for (const row of rows) {
    const total = rowTotalScore(row);
    if (total == null) continue;
    weighted += total * row.memberCount;
    totalMembers += row.memberCount;
  }
  if (totalMembers === 0) return null;
  return round1(weighted / totalMembers);
}

function mapSingleGroupDay(ymd: string, row: GroupRow | undefined): DaywiseTrendDay {
  return {
    ymd,
    displayDate: displayDay(ymd),
    weekday: weekdayLong(ymd),
    attendanceScore: row ? componentScore(row, 'attendance') : 0,
    reflectionScore: row ? componentScore(row, 'reflection') : 0,
    quizScore: row ? componentScore(row, 'quiz') : 0,
    activityScore: row ? componentScore(row, 'activity') : 0,
    totalScore: row ? rowTotalScore(row) : null,
    status: row?.status ?? 'pending',
    weights: row ? rowWeights(row) : emptyWeights(),
    quizApplicable: row?.quizApplicable ?? false,
    activityApplicable: row?.activityApplicable ?? false,
    reflectionApplicable: row?.reflectionApplicable ?? false,
    attendanceApplicable: row?.attendanceApplicable ?? false,
    activityPending: row?.activityPending ?? false,
    reflectionPending: row?.reflectionPending ?? false,
  };
}

function mapOverallDay(ymd: string, rows: GroupRow[]): DaywiseTrendDay {
  const representative = rows.find((row) => row.attendanceApplicable) ?? rows[0];
  const anyPending = rows.some((row) => row.activityApplicable && row.activityPending);
  const allPending =
    rows.length > 0 && rows.every((row) => row.activityApplicable && row.activityPending);
  const activityPending = rows.some((row) => row.activityApplicable && row.activityPending);
  const reflectionPending = rows.some((row) => row.reflectionApplicable && row.reflectionPending);

  return {
    ymd,
    displayDate: displayDay(ymd),
    weekday: weekdayLong(ymd),
    attendanceScore: weightedMean(
      rows,
      (row) => row.attendanceScore,
      (row) => row.attendanceApplicable,
    ),
    reflectionScore: weightedMean(
      rows,
      (row) => row.reflectionScore,
      (row) => row.reflectionApplicable,
    ),
    quizScore: weightedMean(
      rows,
      (row) => row.quizScore,
      (row) => row.quizApplicable,
    ),
    activityScore: weightedMean(
      rows,
      (row) => row.activityScore,
      (row) => row.activityApplicable && !row.activityPending,
    ),
    totalScore: weightedTotalMean(rows),
    status: allPending ? 'pending' : anyPending ? 'caution' : (representative?.status ?? 'pending'),
    weights: representative ? rowWeights(representative) : emptyWeights(),
    quizApplicable: rows.some((row) => row.quizApplicable),
    activityApplicable: rows.some((row) => row.activityApplicable),
    reflectionApplicable: rows.some((row) => row.reflectionApplicable),
    attendanceApplicable: rows.some((row) => row.attendanceApplicable),
    activityPending,
    reflectionPending,
  };
}

async function resolveTrendRange(query: Record<string, unknown>, courseIds: string[]) {
  const from = typeof query.from === 'string' ? query.from : '';
  const to = typeof query.to === 'string' ? query.to : '';
  if (from && to) return parseHeatmapRange(query, courseIds);

  const yesterday = shiftYmd(istYmd(), -1);
  const reportable = (await listReportableYmdsForCourses(yesterday, courseIds)).filter(
    (ymd) => !isSundayYmd(ymd),
  );
  const selected = reportable.slice(0, 7);
  if (selected.length === 0) return { from: yesterday, to: yesterday };
  return { from: selected[selected.length - 1]!, to: selected[0]! };
}

function reportableDaysInRange(from: string, to: string, reportable: string[]) {
  return reportable.filter((ymd) => ymd >= from && ymd <= to && !isSundayYmd(ymd));
}

export async function loadDaywisePerformanceTrend(
  query: Record<string, unknown>,
  courseIdOrIds: string | string[],
): Promise<DaywiseTrendPayload> {
  const courseIds = normalizeCourseIds(courseIdOrIds);
  const range = await resolveTrendRange(query, courseIds);
  const groupId = typeof query.groupId === 'string' && query.groupId ? query.groupId : null;

  let groupName: string | null = null;
  let scopedCourseIds = courseIds;
  if (groupId) {
    const group = await prisma.group.findFirst({
      where: { id: groupId, courseId: { in: courseIds } },
      select: { name: true, courseId: true },
    });
    if (!group) throw new AppError(404, 'Group not found');
    if (!group.courseId) throw new AppError(400, 'Group program is not configured');
    groupName = group.name;
    scopedCourseIds = [group.courseId];
  }

  const courseFilter = scopedCourseIds.length === 1 ? scopedCourseIds[0]! : { in: scopedCourseIds };
  const yesterday = shiftYmd(istYmd(), -1);
  const allReportable = (await listReportableYmdsForCourses(yesterday, scopedCourseIds)).filter(
    (ymd) => !isSundayYmd(ymd),
  );
  const ymds = reportableDaysInRange(range.from, range.to, allReportable);
  if (ymds.length > 0) {
    await Promise.all(
      scopedCourseIds.map((courseId) => ensureGroupDailyScoresForDates(ymds, courseId)),
    );
  }

  const persistedRows =
    ymds.length === 0
      ? []
      : await prisma.groupDailyPerformance.findMany({
          where: {
            date: { in: ymds.map(istDateOnly) },
            group: { courseId: courseFilter },
            ...(groupId ? { groupId } : {}),
          },
        });
  const rowsByDay = new Map<string, GroupRow[]>();
  for (const row of persistedRows) {
    const ymd = ymdFromDate(row.date);
    const mapped: GroupRow = {
      memberCount: row.memberCount,
      quizScore: row.quizScore,
      attendanceScore: row.attendanceScore,
      activityScore: row.activityScore,
      reflectionScore: row.reflectionScore,
      dailyScore: row.dailyScore,
      status: row.status,
      quizWeight: row.quizWeight,
      attendanceWeight: row.attendanceWeight,
      activityWeight: row.activityWeight,
      reflectionWeight: row.reflectionWeight,
      quizApplicable: row.quizApplicable,
      activityApplicable: row.activityApplicable,
      reflectionApplicable: row.reflectionApplicable,
      attendanceApplicable: row.attendanceApplicable,
      activityPending: row.activityPending,
      reflectionPending: row.reflectionPending,
    };
    const rows = rowsByDay.get(ymd);
    if (rows) rows.push(mapped);
    else rowsByDay.set(ymd, [mapped]);
  }

  const days: DaywiseTrendDay[] = [];
  for (const ymd of ymds) {
    const mapped = rowsByDay.get(ymd) ?? [];
    if (groupId) {
      days.push(mapSingleGroupDay(ymd, mapped[0]));
    } else if (mapped.length > 0) {
      days.push(mapOverallDay(ymd, mapped));
    }
  }

  return {
    from: ymds[ymds.length - 1] ?? range.from,
    to: ymds[0] ?? range.to,
    groupId,
    groupName,
    days,
  };
}
