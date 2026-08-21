import { prisma } from './prisma.js';
import { activityHasGroup, activityHasIndividual } from './activity-caps.js';
import { overallGroup, overallIndividual } from './leaderboard.js';
import {
  istDisplayDate,
  istInstantBounds,
  istYmd,
  shiftYmd,
  ymdDayBounds,
} from './ist-date.js';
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
    score: number;
  }[];
  individualLeaderboard: {
    rank: number;
    studentId: string;
    fullName: string;
    groupName: string | null;
    score: number;
  }[];
}

type StudentScope = { isGhost: false; isActive?: boolean; groupId?: string };

function registeredScope(groupId?: string): StudentScope {
  return groupId ? { ...realStudentWhere, groupId } : { ...realStudentWhere };
}

function activeScope(groupId?: string): StudentScope {
  return groupId ? { ...realActiveStudentWhere, groupId } : { ...realActiveStudentWhere };
}

function trendFrom(current: number | null, previous: number | null): MetricTrend {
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

function inclusiveDbBounds(from: string, to: string) {
  return { start: ymdDayBounds(from).start, end: ymdDayBounds(to).end };
}

function inclusiveInstantBounds(from: string, to: string) {
  return { start: istInstantBounds(from).start, end: istInstantBounds(to).end };
}

function daysInclusive(from: string, to: string) {
  const start = ymdDayBounds(from).start.getTime();
  const end = ymdDayBounds(to).start.getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

function previousWindow(from: string, to: string) {
  const length = daysInclusive(from, to);
  return { from: shiftYmd(from, -length), to: shiftYmd(from, -1) };
}

function parseYmd(raw: unknown) {
  if (raw == null || raw === '') return undefined;
  const value = String(raw);
  if (!YMD.test(value)) return null;
  return value;
}

export type DashboardRange =
  | { from: string; to: string; error?: never }
  | { error: string; from?: never; to?: never };

export function resolveDashboardRange(query: Record<string, unknown>): DashboardRange {
  const today = istYmd();
  const minFrom = shiftYmd(today, -MAX_SPAN_DAYS);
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
    from = today;
    to = today;
  }

  if (from > to) return { error: 'from must be on or before to' as const };
  if (to > today) return { error: 'to cannot be after today' as const };
  if (from < minFrom) return { error: 'from cannot be more than 3 months before today' as const };
  if (daysInclusive(from, to) > MAX_SPAN_DAYS) return { error: 'range cannot exceed 92 days' as const };
  return { from, to };
}

export function parseDashboardGroupId(raw: unknown) {
  if (raw == null || raw === '' || raw === 'all') return undefined;
  const value = String(raw);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(value)) return null;
  return value;
}

function mean(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

async function attendanceSnapshot(from: string, to: string, roster: number, scope: StudentScope) {
  const { start, end } = inclusiveDbBounds(from, to);
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end } },
    select: { date: true },
  });
  if (sessions.length === 0) {
    return { present: null as number | null, absent: null as number | null, pct: null as number | null };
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
  return { present, absent, pct };
}

async function quizSnapshot(from: string, to: string, totalStudents: number, scope: StudentScope) {
  const { start, end } = inclusiveDbBounds(from, to);
  const attempts = await prisma.quizAttempt.findMany({
    where: {
      isAuthoritative: true,
      status: { in: ['submitted', 'auto_submitted'] },
      student: scope,
      quiz: {
        scheduledDate: { gte: start, lt: end },
        status: { in: ['published', 'closed'] },
      },
    },
    select: { studentId: true, score: true, maxScore: true },
  });
  if (attempts.length === 0) {
    const quizCount = await prisma.quiz.count({
      where: { scheduledDate: { gte: start, lt: end }, status: { in: ['published', 'closed'] } },
    });
    if (quizCount === 0) {
      return { participation: null as number | null, completed: null as number | null, avgPct: null as number | null };
    }
    return { participation: totalStudents > 0 ? 0 : null, completed: 0, avgPct: null };
  }
  const completedIds = new Set(attempts.map((a) => a.studentId));
  const completed = completedIds.size;
  const participation = totalStudents > 0 ? Math.round((completed / totalStudents) * 100) : null;
  const ratios = attempts.filter((a) => a.maxScore > 0).map((a) => a.score / a.maxScore);
  const avgPct =
    ratios.length > 0 ? Math.round((ratios.reduce((s, n) => s + n, 0) / ratios.length) * 100) : null;
  return { participation, completed, avgPct };
}

async function activitySnapshot(from: string, to: string, scope: StudentScope, groupId?: string) {
  const { start, end } = inclusiveDbBounds(from, to);
  const [activities, students, groups] = await Promise.all([
    prisma.activity.findMany({
      where: { activityDate: { gte: start, lt: end }, status: { not: 'draft' } },
      include: {
        applicableGroups: true,
        individualScores: { select: { studentId: true } },
        groupScores: { select: { groupId: true } },
      },
    }),
    prisma.student.findMany({ where: scope, select: { id: true, groupId: true } }),
    prisma.group.findMany({
      where: { active: true, ...(groupId ? { id: groupId } : {}) },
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

async function reflectionSnapshot(from: string, to: string, roster: number, scope: StudentScope) {
  const { start, end } = inclusiveDbBounds(from, to);
  const reflections = await prisma.reflection.findMany({
    where: { scheduledDate: { gte: start, lt: end }, status: { in: ['published', 'closed'] } },
    select: { id: true },
  });
  if (reflections.length === 0) return null;
  const count = await prisma.reflectionSubmission.count({
    where: { reflectionId: { in: reflections.map((r) => r.id) }, student: scope },
  });
  return { count, eligible: roster * reflections.length };
}

async function leaderboardSnippets(groupId?: string) {
  const [individuals, groups] = await Promise.all([overallIndividual(), overallGroup()]);
  const individualRows = (groupId ? individuals.filter((r) => r.groupId === groupId) : individuals)
    .filter((r) => r.attempted)
    .slice(0, TOP_N)
    .map((r) => ({
      rank: r.rank,
      studentId: r.studentId,
      fullName: r.fullName,
      groupName: r.groupName,
      score: r.score,
    }));
  const groupRows = (groupId ? groups.filter((r) => r.groupId === groupId) : groups)
    .filter((r) => r.attempted)
    .slice(0, TOP_N)
    .map((r) => ({
      rank: r.rank,
      groupId: r.groupId,
      groupName: r.groupName,
      members: r.memberCount,
      score: r.score,
    }));
  return { individualRows, groupRows };
}

function dashValue(metric: MetricTrend) {
  return metric.value == null ? '' : metric.value;
}

export function dashboardExportSheets(payload: DashboardPayload) {
  const { kpis } = payload;
  const rangeLabel =
    payload.from === payload.to ? payload.displayFrom : `${payload.displayFrom} – ${payload.displayTo}`;
  return [
    {
      name: 'KPIs',
      rows: [
        { metric: 'Range', value: rangeLabel, extra: '' },
        { metric: 'Group', value: payload.groupId ?? 'All groups', extra: '' },
        { metric: 'Total students', value: kpis.totalStudents, extra: 'Registered in program' },
        { metric: 'New registrations', value: kpis.newRegistrations, extra: '' },
        { metric: 'Present', value: dashValue(kpis.present), extra: kpis.present.delta ?? '' },
        { metric: 'Absent', value: dashValue(kpis.absent), extra: kpis.absent.delta ?? '' },
        { metric: 'Attendance %', value: dashValue(kpis.attendancePct), extra: kpis.attendancePct.delta ?? '' },
        {
          metric: 'Quiz participation %',
          value: kpis.quizParticipation.value ?? '',
          extra:
            kpis.quizParticipation.completed == null
              ? ''
              : `${kpis.quizParticipation.completed} / ${kpis.quizParticipation.total}`,
        },
        { metric: 'Avg quiz score %', value: dashValue(kpis.avgQuizScore), extra: kpis.avgQuizScore.delta ?? '' },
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
        totalScore: row.score,
      })),
    },
    {
      name: 'Individual leaderboard',
      rows: payload.individualLeaderboard.map((row) => ({
        rank: row.rank,
        student: row.fullName,
        group: row.groupName ?? '',
        totalScore: row.score,
      })),
    },
  ];
}

export async function loadDashboard(from: string, to: string, groupId?: string): Promise<DashboardPayload> {
  const registered = registeredScope(groupId);
  const active = activeScope(groupId);
  const prev = previousWindow(from, to);
  const instant = inclusiveInstantBounds(from, to);

  const [totalStudents, newRegistrations, activeRoster, boards] = await Promise.all([
    prisma.student.count({ where: registered }),
    prisma.student.count({
      where: { ...registered, createdAt: { gte: instant.start, lt: instant.end } },
    }),
    prisma.student.count({ where: active }),
    leaderboardSnippets(groupId),
  ]);

  const [attendanceNow, attendancePrev, quizNow, quizPrev, activitiesNow, activitiesPrev, reflectionsNow, reflectionsPrev] =
    await Promise.all([
      attendanceSnapshot(from, to, activeRoster, active),
      attendanceSnapshot(prev.from, prev.to, activeRoster, active),
      quizSnapshot(from, to, activeRoster, active),
      quizSnapshot(prev.from, prev.to, activeRoster, active),
      activitySnapshot(from, to, active, groupId),
      activitySnapshot(prev.from, prev.to, active, groupId),
      reflectionSnapshot(from, to, activeRoster, active),
      reflectionSnapshot(prev.from, prev.to, activeRoster, active),
    ]);

  const activityTrend = trendFrom(activitiesNow?.value ?? null, activitiesPrev?.value ?? null);
  const reflectionTrend = trendFrom(reflectionsNow?.count ?? null, reflectionsPrev?.count ?? null);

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
        total: activeRoster,
      },
      avgQuizScore: trendFrom(quizNow.avgPct, quizPrev.avgPct),
      activitiesCompleted: {
        ...activityTrend,
        scored: activitiesNow?.scored ?? null,
        eligible: activitiesNow?.eligible ?? null,
      },
      reflectionsSubmitted: {
        ...reflectionTrend,
        eligible: reflectionsNow?.eligible ?? null,
      },
    },
    groupLeaderboard: boards.groupRows,
    individualLeaderboard: boards.individualRows,
  };
}
