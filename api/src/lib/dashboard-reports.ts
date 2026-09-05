import { prisma } from './prisma.js';
import { activityHasGroup, activityHasIndividual } from './activity-caps.js';
import { overallAsOfEndOfDay, overallBoardsAsOf } from './leaderboard.js';
import { istDisplayDate, istInstantBounds, istYmd, shiftYmd, ymdDayBounds } from './ist-date.js';
import { loadProgramWindow, loadUnionProgramWindow, type ProgramWindow } from './settings.js';
import {
  type ProgramScope,
  type ProgramFilter,
  studentWhere,
  studentWhereFilter,
} from './program-scope.js';
import { realActiveStudentWhere, realStudentWhere } from './real-student.js';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const TOP_N = 5;
const MAX_SPAN_DAYS = 92;

export type TrendDirection = 'up' | 'down' | 'flat';

export interface MetricTrend {
  value: number | null;
  delta: number | null;
  direction: TrendDirection | null;
}

export interface DashboardPayload {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  groupId: string | null;
  kpis: {
    totalStudents: number;
    newRegistrations: number;
    present: MetricTrend;
    absent: MetricTrend;
    attendancePct: MetricTrend;
    quizParticipation: {
      value: number | null;
      completed: number | null;
      total: number;
    };
    avgQuizScore: MetricTrend;
    activitiesCompleted: MetricTrend & { scored: number | null; eligible: number | null };
    reflectionsSubmitted: MetricTrend & { eligible: number | null };
  };
  groupLeaderboard: {
    rank: number;
    groupId: string;
    groupName: string;
    members: number;
    total: number;
    score: number;
    percentage: number | null;
  }[];
  individualLeaderboard: {
    rank: number;
    studentId: string;
    fullName: string;
    groupName: string | null;
    total: number;
    score: number;
    percentage: number | null;
  }[];
}

export type StudentScope = {
  isGhost: false;
  isActive?: boolean;
  collegeId?: string | { in: string[] };
  courseId?: string | { in: string[] };
  groupId?: string;
  createdAt?: { lt: Date };
  group?: { id?: string; mentor?: { id: string } };
};

function isProgramFilter(scope: ProgramScope | ProgramFilter): scope is ProgramFilter {
  return Array.isArray((scope as ProgramFilter).courseIds);
}

export function courseIdsFrom(scope: ProgramScope | ProgramFilter): string[] {
  return isProgramFilter(scope) ? scope.courseIds : [scope.courseId];
}

function courseWhere(scope: ProgramScope | ProgramFilter): string | { in: string[] } {
  const ids = courseIdsFrom(scope);
  return ids.length === 1 ? ids[0]! : { in: ids };
}

export function registeredScope(
  scope: ProgramScope | ProgramFilter,
  groupId?: string,
  mentorId?: string,
): StudentScope {
  const base = isProgramFilter(scope)
    ? { ...realStudentWhere, ...studentWhereFilter(scope) }
    : { ...realStudentWhere, ...studentWhere(scope) };
  return withMentor(base, groupId, mentorId);
}

export function activeScope(
  scope: ProgramScope | ProgramFilter,
  groupId?: string,
  mentorId?: string,
): StudentScope {
  const base = isProgramFilter(scope)
    ? { ...realActiveStudentWhere, ...studentWhereFilter(scope) }
    : { ...realActiveStudentWhere, ...studentWhere(scope) };
  return withMentor(base, groupId, mentorId);
}

function withMentor(base: StudentScope, groupId?: string, mentorId?: string): StudentScope {
  if (!mentorId) {
    return groupId ? { ...base, groupId } : base;
  }
  return {
    ...base,
    group: {
      ...(groupId ? { id: groupId } : {}),
      mentor: { id: mentorId },
    },
  };
}

function metric(value: number | null): MetricTrend {
  return { value, delta: null, direction: null };
}

export function trendFrom(current: number | null, previous: number | null): MetricTrend {
  if (current == null) {
    return { value: null, delta: null, direction: null };
  }
  if (previous == null) {
    return { value: current, delta: null, direction: null };
  }
  const delta = Math.round((current - previous) * 10) / 10;
  const direction: TrendDirection = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  return { value: current, delta, direction };
}

export function previousWindow(from: string, to: string) {
  const length = daysInclusive(from, to);
  return { from: shiftYmd(from, -length), to: shiftYmd(from, -1) };
}

export function inclusiveDbBounds(from: string, to: string) {
  return { start: ymdDayBounds(from).start, end: ymdDayBounds(to).end };
}

export function inclusiveInstantBounds(from: string, to: string) {
  return { start: istInstantBounds(from).start, end: istInstantBounds(to).end };
}

export function explicitDashboardRange(
  query: Record<string, unknown>,
  courseIdOrIds: string | string[],
) {
  const fromRaw = parseYmd(query.from);
  const toRaw = parseYmd(query.to);
  const dateRaw = parseYmd(query.date);
  if (fromRaw === undefined && toRaw === undefined && dateRaw === undefined)
    return Promise.resolve(null);
  return resolveDashboardRange(query, courseIdOrIds);
}

export function normalizeCourseIds(courseIdOrIds: string | string[]): string[] {
  return Array.isArray(courseIdOrIds) ? courseIdOrIds : [courseIdOrIds];
}

function daysInclusive(from: string, to: string) {
  const start = ymdDayBounds(from).start.getTime();
  const end = ymdDayBounds(to).start.getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

function parseYmd(raw: unknown) {
  if (raw == null || raw === '') return undefined;
  const value = String(raw);
  if (!YMD.test(value)) return null;
  return value;
}

export type DashboardRange =
  { from: string; to: string; error?: never } | { error: string; from?: never; to?: never };

export function filterDateBounds(window: ProgramWindow, today = istYmd()) {
  if (window.start && window.end) {
    const maxTo = window.end < today ? window.end : today;
    return { minFrom: window.start, maxTo, programLocked: true as const };
  }
  return { minFrom: shiftYmd(today, -MAX_SPAN_DAYS), maxTo: today, programLocked: false as const };
}

export async function resolveDashboardRange(
  query: Record<string, unknown>,
  courseIdOrIds: string | string[],
): Promise<DashboardRange> {
  const today = istYmd();
  const courseIds = normalizeCourseIds(courseIdOrIds);
  const window =
    courseIds.length === 0
      ? ({ start: null, end: null } satisfies ProgramWindow)
      : courseIds.length === 1
        ? await loadProgramWindow(courseIds[0]!)
        : await loadUnionProgramWindow(courseIds);
  const bounds = filterDateBounds(window, today);
  const fromRaw = parseYmd(query.from);
  const toRaw = parseYmd(query.to);
  const dateRaw = parseYmd(query.date);
  if (fromRaw === null || toRaw === null || dateRaw === null) {
    return { error: 'from, to, and date must be YYYY-MM-DD' as const };
  }

  let from: string;
  let to: string;
  if (fromRaw || toRaw) {
    if (!fromRaw || !toRaw) return { error: 'from and to are required together' as const };
    from = fromRaw;
    to = toRaw;
  } else if (dateRaw) {
    from = dateRaw;
    to = dateRaw;
  } else {
    from = bounds.maxTo;
    to = bounds.maxTo;
  }

  if (from > to) return { error: 'from must be on or before to' as const };
  if (to > today) return { error: 'to cannot be after today' as const };
  if (bounds.programLocked) {
    if (from < bounds.minFrom)
      return { error: 'from cannot be before the induction start date' as const };
    if (to > bounds.maxTo) return { error: 'to cannot be after the induction end date' as const };
  } else {
    if (from < bounds.minFrom)
      return { error: 'from cannot be more than 3 months before today' as const };
    if (daysInclusive(from, to) > MAX_SPAN_DAYS)
      return { error: 'range cannot exceed 92 days' as const };
  }
  return { from, to };
}

export function parseDashboardGroupId(raw: unknown) {
  if (raw == null || raw === '' || raw === 'all') return undefined;
  const value = String(raw);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(value)) return null;
  return value;
}

export function parseDashboardMentorId(raw: unknown) {
  return parseDashboardGroupId(raw);
}

function mean(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

export function reportEventWindow(from: string, to: string) {
  return { eventStart: ymdDayBounds(from).start, eventEnd: ymdDayBounds(to).end };
}

export async function rangeAttendanceForStudents(
  from: string,
  to: string,
  studentIds: string[],
  courseId?: string | { in: string[] },
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const sessionCount = await prisma.attendanceSession.count({
    where: { date: { gte: start, lt: end }, ...(courseId ? { courseId } : {}) },
  });
  const empty = {
    sessions: sessionCount,
    present: null as number | null,
    absent: null as number | null,
    pct: null as number | null,
    presentIds: [] as string[],
    recordsByStudent: new Map<string, number>(),
  };
  if (sessionCount === 0 || studentIds.length === 0) return empty;

  const records = await prisma.attendanceRecord.findMany({
    where: {
      status: 'present',
      studentId: { in: studentIds },
      session: { date: { gte: start, lt: end } },
    },
    select: { studentId: true },
  });
  const recordsByStudent = new Map<string, number>();
  for (const row of records) {
    recordsByStudent.set(row.studentId, (recordsByStudent.get(row.studentId) ?? 0) + 1);
  }
  const presentIds = [...recordsByStudent.keys()];
  const roster = studentIds.length;
  const pct = Math.round((records.length / (roster * sessionCount)) * 1000) / 10;
  return {
    sessions: sessionCount,
    present: presentIds.length,
    absent: roster - presentIds.length,
    pct,
    presentIds,
    recordsByStudent,
  };
}

export async function attendanceSnapshot(
  from: string,
  to: string,
  roster: number,
  scope: StudentScope,
  courseId?: string | { in: string[] },
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end }, ...(courseId ? { courseId } : {}) },
    select: { date: true },
  });
  if (sessions.length === 0) {
    return {
      present: null as number | null,
      absent: null as number | null,
      pct: null as number | null,
      presentIds: [] as string[],
    };
  }

  const daysWithSessions = new Set(sessions.map((s) => istYmd(s.date)));
  const records = await prisma.attendanceRecord.findMany({
    where: {
      status: 'present',
      session: { date: { gte: start, lt: end } },
      student: scope,
    },
    select: { studentId: true, session: { select: { date: true } } },
  });

  const presentByDay = new Map<string, Set<string>>();
  for (const ymd of daysWithSessions) presentByDay.set(ymd, new Set());
  for (const row of records) {
    presentByDay.get(istYmd(row.session.date))?.add(row.studentId);
  }

  const dailyPresent = [...presentByDay.values()].map((ids) => ids.size);
  const avgPresent = mean(dailyPresent);
  const present = Math.round(avgPresent);
  const absent = Math.max(0, roster - present);
  const pct = roster > 0 ? Math.round((avgPresent / roster) * 100) : null;
  const presentIds = [...new Set(records.map((row) => row.studentId))];
  return { present, absent, pct, presentIds };
}

export async function quizSnapshot(
  from: string,
  to: string,
  presentIds: Set<string>,
  scope: StudentScope,
  courseId?: string | { in: string[] },
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const eligible = presentIds.size;
  const attempts = await prisma.quizAttempt.findMany({
    where: {
      isAuthoritative: true,
      disqualified: false,
      status: { in: ['submitted', 'auto_submitted'] },
      student: scope,
      quiz: {
        ...(courseId ? { courseId } : {}),
        scheduledDate: { gte: start, lt: end },
        status: { in: ['published', 'closed'] },
      },
    },
    select: { studentId: true, score: true, maxScore: true },
  });
  const amongPresent = attempts.filter((a) => presentIds.has(a.studentId));
  if (amongPresent.length === 0) {
    const quizCount = await prisma.quiz.count({
      where: {
        ...(courseId ? { courseId } : {}),
        scheduledDate: { gte: start, lt: end },
        status: { in: ['published', 'closed'] },
      },
    });
    if (quizCount === 0) {
      return {
        participation: null as number | null,
        completed: null as number | null,
        avgPct: null as number | null,
      };
    }
    return { participation: eligible > 0 ? 0 : null, completed: 0, avgPct: null };
  }
  const completedIds = new Set(amongPresent.map((a) => a.studentId));
  const completed = completedIds.size;
  const participation = eligible > 0 ? Math.round((completed / eligible) * 100) : null;
  const ratios = amongPresent.filter((a) => a.maxScore > 0).map((a) => a.score / a.maxScore);
  const avgPct =
    ratios.length > 0
      ? Math.round((ratios.reduce((s, n) => s + n, 0) / ratios.length) * 100)
      : null;
  return { participation, completed, avgPct };
}

async function activitySnapshot(
  from: string,
  to: string,
  scope: StudentScope,
  courseId?: string | { in: string[] },
  groupId?: string,
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const [activities, students, groups] = await Promise.all([
    prisma.activity.findMany({
      where: {
        ...(courseId ? { courseId } : {}),
        activityDate: { gte: start, lt: end },
        status: { not: 'draft' },
      },
      include: {
        applicableGroups: true,
        individualScores: { select: { studentId: true } },
        groupScores: { select: { groupId: true } },
      },
    }),
    prisma.student.findMany({ where: scope, select: { id: true, groupId: true } }),
    prisma.group.findMany({
      where: {
        active: true,
        ...(courseId ? { courseId } : {}),
        ...(groupId ? { id: groupId } : {}),
      },
      select: { id: true },
    }),
  ]);
  if (activities.length === 0) return null;

  let eligible = 0;
  let scored = 0;
  let used = 0;

  for (const activity of activities) {
    const restricted = activity.applicableGroups.map((g) => g.groupId);
    if (groupId && restricted.length > 0 && !restricted.includes(groupId)) continue;
    used += 1;
    const allowedGroups = restricted.length > 0 ? new Set(restricted) : null;
    const eligibleStudents = students.filter(
      (s) => !allowedGroups || (s.groupId != null && allowedGroups.has(s.groupId)),
    );
    const eligibleGroups = groups.filter((g) => !allowedGroups || allowedGroups.has(g.id));

    if (activityHasIndividual(activity.type)) {
      const eligibleIds = new Set(eligibleStudents.map((s) => s.id));
      eligible += eligibleStudents.length;
      scored += activity.individualScores.filter((row) => eligibleIds.has(row.studentId)).length;
    }
    if (activityHasGroup(activity.type)) {
      const eligibleIds = new Set(eligibleGroups.map((g) => g.id));
      eligible += eligibleGroups.length;
      scored += activity.groupScores.filter((row) => eligibleIds.has(row.groupId)).length;
    }
  }

  if (used === 0 || eligible === 0) return null;
  return { value: Math.round((scored / eligible) * 100), scored, eligible };
}

async function reflectionSnapshot(
  from: string,
  to: string,
  presentIds: Set<string>,
  scope: StudentScope,
  courseId?: string | { in: string[] },
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const reflections = await prisma.reflection.findMany({
    where: {
      ...(courseId ? { courseId } : {}),
      scheduledDate: { gte: start, lt: end },
      status: { in: ['published', 'closed'] },
    },
    select: { id: true },
  });
  if (reflections.length === 0) return null;
  const presentList = [...presentIds];
  const count = await prisma.reflectionSubmission.count({
    where: {
      reflectionId: { in: reflections.map((r) => r.id) },
      student: scope,
      studentId: { in: presentList },
    },
  });
  return { count, eligible: presentIds.size * reflections.length };
}

async function leaderboardSnippets(to: string, courseIds: string[], groupId?: string) {
  const boards = await Promise.all(
    courseIds.map((courseId) => overallBoardsAsOf(overallAsOfEndOfDay(to, courseId, groupId))),
  );
  const individuals = boards.flatMap((b) => b.individuals);
  const groups = boards.flatMap((b) => b.groups);
  const individualRows = assignTopN(
    [...individuals]
      .filter((r) => r.attempted)
      .sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || b.score - a.score)
      .map((r) => ({
        studentId: r.studentId,
        fullName: r.fullName,
        groupName: r.groupName,
        total: r.total,
        score: r.score,
        percentage: r.percentage,
      })),
  );
  const groupRows = assignTopN(
    [...groups]
      .filter((r) => r.attempted)
      .sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || b.score - a.score)
      .map((r) => ({
        groupId: r.groupId,
        groupName: r.groupName,
        members: r.memberCount,
        total: r.total,
        score: r.score,
        percentage: r.percentage,
      })),
  );
  return { individualRows, groupRows };
}

function assignTopN<T extends { score: number }>(rows: T[]) {
  return rows.slice(0, TOP_N).map((row, index) => ({ ...row, rank: index + 1 }));
}

function dashValue(metric: MetricTrend) {
  return metric.value == null ? '' : metric.value;
}

export function dashboardExportSheets(payload: DashboardPayload) {
  const { kpis } = payload;
  const rangeLabel =
    payload.from === payload.to
      ? payload.displayFrom
      : `${payload.displayFrom} – ${payload.displayTo}`;
  return [
    {
      name: 'KPIs',
      rows: [
        { metric: 'Range', value: rangeLabel, extra: '' },
        { metric: 'Group', value: payload.groupId ?? 'All groups', extra: '' },
        {
          metric: 'Total students',
          value: kpis.totalStudents,
          extra: `Registered as of ${payload.displayTo}`,
        },
        { metric: 'New registrations', value: kpis.newRegistrations, extra: '' },
        { metric: 'Present', value: dashValue(kpis.present), extra: '' },
        { metric: 'Absent', value: dashValue(kpis.absent), extra: '' },
        { metric: 'Attendance %', value: dashValue(kpis.attendancePct), extra: '' },
        {
          metric: 'Quiz participation %',
          value: kpis.quizParticipation.value ?? '',
          extra:
            kpis.quizParticipation.completed == null
              ? ''
              : `${kpis.quizParticipation.completed} / ${kpis.quizParticipation.total}`,
        },
        { metric: 'Avg quiz score %', value: dashValue(kpis.avgQuizScore), extra: '' },
        {
          metric: 'Activities completed %',
          value: dashValue(kpis.activitiesCompleted),
          extra:
            kpis.activitiesCompleted.scored == null || kpis.activitiesCompleted.eligible == null
              ? ''
              : `${kpis.activitiesCompleted.scored} / ${kpis.activitiesCompleted.eligible}`,
        },
        {
          metric: 'Reflections submitted',
          value: dashValue(kpis.reflectionsSubmitted),
          extra:
            kpis.reflectionsSubmitted.eligible == null || kpis.reflectionsSubmitted.value == null
              ? ''
              : `${kpis.reflectionsSubmitted.value} / ${kpis.reflectionsSubmitted.eligible}`,
        },
      ],
    },
    {
      name: 'Group leaderboard',
      rows: payload.groupLeaderboard.map((row) => ({
        rank: row.rank,
        group: row.groupName,
        members: row.members,
        total: row.total,
        score: row.score,
        percentage: row.percentage ?? '',
      })),
    },
    {
      name: 'Individual leaderboard',
      rows: payload.individualLeaderboard.map((row) => ({
        rank: row.rank,
        student: row.fullName,
        group: row.groupName ?? '',
        total: row.total,
        score: row.score,
        percentage: row.percentage ?? '',
      })),
    },
  ];
}

export async function loadDashboard(
  from: string,
  to: string,
  scope: ProgramScope | ProgramFilter,
  groupId?: string,
): Promise<DashboardPayload> {
  const ids = courseIdsFrom(scope);
  const courseFilter = courseWhere(scope);
  const registered = registeredScope(scope, groupId);
  const instant = inclusiveInstantBounds(from, to);
  const active = { ...activeScope(scope, groupId), createdAt: { lt: instant.end } };
  const prev = previousWindow(from, to);
  const prevActive = {
    ...activeScope(scope, groupId),
    createdAt: { lt: inclusiveInstantBounds(prev.from, prev.to).end },
  };

  const [totalStudents, newRegistrations, activeRoster, prevRoster, boards] = await Promise.all([
    prisma.student.count({
      where: { ...registered, createdAt: { lt: instant.end } },
    }),
    prisma.student.count({
      where: { ...registered, createdAt: { gte: instant.start, lt: instant.end } },
    }),
    prisma.student.count({ where: active }),
    prisma.student.count({ where: prevActive }),
    leaderboardSnippets(to, ids, groupId),
  ]);

  const [attendanceNow, attendancePrev, activitiesNow] = await Promise.all([
    attendanceSnapshot(from, to, activeRoster, active, courseFilter),
    attendanceSnapshot(prev.from, prev.to, prevRoster, prevActive, courseFilter),
    activitySnapshot(from, to, active, courseFilter, groupId),
  ]);
  const presentIds = new Set(attendanceNow.presentIds);
  const [quizNow, reflectionsNow] = await Promise.all([
    quizSnapshot(from, to, presentIds, active, courseFilter),
    reflectionSnapshot(from, to, presentIds, active, courseFilter),
  ]);

  return {
    from,
    to,
    displayFrom: istDisplayDate(ymdDayBounds(from).start),
    displayTo: istDisplayDate(ymdDayBounds(to).start),
    groupId: groupId ?? null,
    kpis: {
      totalStudents,
      newRegistrations,
      present: trendFrom(attendanceNow.present, attendancePrev.present),
      absent: trendFrom(attendanceNow.absent, attendancePrev.absent),
      attendancePct: trendFrom(attendanceNow.pct, attendancePrev.pct),
      quizParticipation: {
        value: quizNow.participation,
        completed: quizNow.completed,
        total: presentIds.size,
      },
      avgQuizScore: metric(quizNow.avgPct),
      activitiesCompleted: {
        ...metric(activitiesNow?.value ?? null),
        scored: activitiesNow?.scored ?? null,
        eligible: activitiesNow?.eligible ?? null,
      },
      reflectionsSubmitted: {
        ...metric(reflectionsNow?.count ?? null),
        eligible: reflectionsNow?.eligible ?? null,
      },
    },
    groupLeaderboard: boards.groupRows,
    individualLeaderboard: boards.individualRows,
  };
}
