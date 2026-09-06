import { randomUUID } from 'node:crypto';
import { ActivityType, type Prisma } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { emitLeaderboardUpdated } from '../socket/emitter.js';

/** Large cohorts (legacy import) can exceed Prisma's default 5s interactive tx limit. */
const DAILY_SCORE_TX = { maxWait: 30_000, timeout: 60_000 } as const;
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
} from './activity-caps.js';
import { inclusiveDbBounds } from './dashboard-reports.js';
import { AppError } from './errors.js';
import { istDateOnly, istDisplayDate, istYmd, shiftYmd } from './ist-date.js';
import { realActiveStudentWhere } from './real-student.js';
import { loadProgramWindow } from './settings.js';
import {
  approvedWeights,
  assignRanks,
  attendancePct,
  buildReflectionBundles,
  calculationScenario,
  mean,
  quizPctIncludingZeros,
  resolveGroupReflectionPct,
  resolveStudentReflectionScore,
  round1,
  scenarioIsComplete,
  scoreStatus,
  sliceReportableDays,
  weightedTotal,
  ymdFromDate,
  type ScoreComponents,
  type ScoreScenario,
  type ScoreStatus,
  type ScoreWeights,
} from './daily-group-score.js';

type ActivityBundle = {
  type: ActivityType;
  maxMarks: number;
  maxIndividualMarks: number | null;
  maxGroupMarks: number | null;
  applicableGroupIds: string[];
  individualByStudent: Map<string, number>;
  groupByGroup: Map<string, number>;
};

type Member = { id: string; name: string };

export type MetricCell = {
  kind: 'na' | 'pending' | 'value';
  value: number | null;
};

export type GroupMatrixRow = {
  rank: number | null;
  groupId: string;
  groupName: string;
  groupCode: string;
  mentorName: string | null;
  memberCount: number;
  attendance: MetricCell;
  reflection: MetricCell;
  quiz: MetricCell;
  activity: MetricCell;
  total: MetricCell;
  status: ScoreStatus;
  scenario: ScoreScenario;
  weights: ScoreWeights;
};

export type GroupMatrixDay = {
  ymd: string;
  displayDate: string;
  weekday: string;
  quizConducted: boolean;
  activityConducted: boolean;
  groups: GroupMatrixRow[];
};

export type GroupMatrixPayload = {
  page: number;
  pageCount: number;
  totalDays: number;
  from: string | null;
  to: string | null;
  days: GroupMatrixDay[];
};

export type GroupDetailStudentRow = {
  rank: number | null;
  studentId: string;
  studentName: string;
  attendance: MetricCell;
  reflection: MetricCell;
  quiz: MetricCell;
  quizMarks: number | null;
  quizMax: number | null;
  activity: MetricCell;
  activityMarks: number | null;
  activityMax: number | null;
  reflectionMarks: number | null;
  reflectionMax: number | null;
  total: MetricCell;
  status: ScoreStatus;
};

export type GroupDetailPayload = {
  groupId: string;
  groupName: string;
  groupCode: string;
  mentorName: string | null;
  memberCount: number;
  ymd: string;
  displayDate: string;
  weekday: string;
  dateTabs: { ymd: string; displayDate: string; weekday: string }[];
  quizConducted: boolean;
  activityConducted: boolean;
  summary: {
    attendance: MetricCell;
    reflection: MetricCell;
    quiz: MetricCell;
    activity: MetricCell;
    total: MetricCell;
    status: ScoreStatus;
  };
  students: GroupDetailStudentRow[];
  scenario: ScoreScenario;
  weights: ScoreWeights;
};

type PersistedGroupRow = {
  groupId: string;
  rank: number | null;
  memberCount: number;
  quizScore: number | null;
  attendanceScore: number | null;
  activityScore: number | null;
  reflectionScore: number | null;
  quizWeight: number;
  attendanceWeight: number;
  activityWeight: number;
  reflectionWeight: number;
  dailyScore: number | null;
  status: ScoreStatus;
  quizApplicable: boolean;
  activityApplicable: boolean;
  reflectionApplicable: boolean;
  attendanceApplicable: boolean;
  activityPending: boolean;
  reflectionPending: boolean;
  calculationScenario: ScoreScenario;
  group: { name: string; code: string; mentor: { name: string } | null };
};

function weekdayLong(ymd: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(
    istDateOnly(ymd),
  );
}

function displayDay(ymd: string) {
  return istDisplayDate(istDateOnly(ymd));
}

function metricCell(applicable: boolean, pending: boolean, value: number | null): MetricCell {
  if (!applicable) return { kind: 'na', value: null };
  if (pending) return { kind: 'pending', value: null };
  return { kind: 'value', value: value == null ? null : round1(value) };
}

function studentLabel(row: {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
}) {
  const full = row.fullName?.trim();
  if (full) return full;
  return [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || 'Student';
}

function activityApplies(activity: ActivityBundle, groupId: string) {
  return activity.applicableGroupIds.length === 0 || activity.applicableGroupIds.includes(groupId);
}

function activityPending(activities: ActivityBundle[], groupId: string, memberIds: string[]) {
  const applicable = activities.filter((activity) => activityApplies(activity, groupId));
  if (applicable.length === 0) return false;
  return applicable.some((activity) => {
    const missingIndividual =
      activityHasIndividual(activity.type) &&
      memberIds.some((id) => !activity.individualByStudent.has(id));
    const missingGroup = activityHasGroup(activity.type) && !activity.groupByGroup.has(groupId);
    return missingIndividual || missingGroup;
  });
}

function individualActivityApplicable(activities: ActivityBundle[], groupId: string) {
  return activities.some(
    (activity) => activityApplies(activity, groupId) && activityHasIndividual(activity.type),
  );
}

function individualActivityPendingForMember(
  memberId: string,
  groupId: string,
  activities: ActivityBundle[],
) {
  const applicable = activities.filter(
    (activity) => activityApplies(activity, groupId) && activityHasIndividual(activity.type),
  );
  if (applicable.length === 0) return false;
  return applicable.some((activity) => !activity.individualByStudent.has(memberId));
}

function memberIndividualActivity(
  memberId: string,
  groupId: string,
  activities: ActivityBundle[],
): { pct: number; marks: number; max: number } | null {
  const applicable = activities.filter(
    (activity) => activityApplies(activity, groupId) && activityHasIndividual(activity.type),
  );
  if (applicable.length === 0) return null;
  const pcts: number[] = [];
  let marks = 0;
  let max = 0;
  for (const activity of applicable) {
    const earned = activity.individualByStudent.get(memberId);
    const cap = individualMax(activity);
    if (earned != null && cap > 0) {
      pcts.push((earned / cap) * 100);
      marks += earned;
      max += cap;
    }
  }
  return { pct: pcts.length === 0 ? 0 : mean(pcts), marks, max };
}

function memberActivity(
  memberId: string,
  groupId: string,
  activities: ActivityBundle[],
): { pct: number; marks: number; max: number } | null {
  const applicable = activities.filter((activity) => activityApplies(activity, groupId));
  if (applicable.length === 0) return null;
  const pcts: number[] = [];
  let marks = 0;
  let max = 0;
  for (const activity of applicable) {
    const parts: number[] = [];
    if (activityHasIndividual(activity.type)) {
      const earned = activity.individualByStudent.get(memberId);
      const cap = individualMax(activity);
      if (earned != null && cap > 0) {
        parts.push((earned / cap) * 100);
        marks += earned;
        max += cap;
      }
    }
    if (activityHasGroup(activity.type)) {
      const earned = activity.groupByGroup.get(groupId);
      const cap = groupMax(activity);
      if (earned != null && cap > 0) {
        parts.push((earned / cap) * 100);
        marks += earned;
        max += cap;
      }
    }
    if (parts.length > 0) pcts.push(mean(parts));
  }
  return { pct: pcts.length === 0 ? 0 : mean(pcts), marks, max };
}

function ymdsInclusive(from: string, to: string) {
  const days: string[] = [];
  let ymd = from;
  while (ymd <= to) {
    days.push(ymd);
    if (ymd === to) break;
    ymd = shiftYmd(ymd, 1);
  }
  return days;
}

async function loadDaySource(ymd: string, courseId: string) {
  const bounds = inclusiveDbBounds(ymd, ymd);
  const studentScope = { ...realActiveStudentWhere, courseId };
  const [groups, quizzes, sessions, reflections, activities] = await Promise.all([
    prisma.group.findMany({
      where: { active: true, courseId },
      select: {
        id: true,
        code: true,
        name: true,
        mentor: { select: { name: true } },
        students: {
          where: studentScope,
          select: { id: true, fullName: true, firstName: true, lastName: true },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.quiz.findMany({
      where: {
        courseId,
        scheduledDate: { gte: bounds.start, lt: bounds.end },
        status: { in: ['published', 'closed'] },
      },
      select: { id: true },
    }),
    prisma.attendanceSession.findMany({
      where: { courseId, date: { gte: bounds.start, lt: bounds.end } },
      select: {
        records: {
          where: { status: 'present', student: studentScope },
          select: { studentId: true },
        },
      },
    }),
    prisma.reflection.findMany({
      where: {
        courseId,
        scheduledDate: { gte: bounds.start, lt: bounds.end },
        status: { in: ['published', 'closed'] },
      },
      select: {
        maxPoints: true,
        submissions: {
          where: { student: studentScope },
          select: { studentId: true, points: true, completedAt: true },
        },
      },
    }),
    prisma.activity.findMany({
      where: {
        courseId,
        activityDate: { gte: bounds.start, lt: bounds.end },
        status: { not: 'draft' },
      },
      select: {
        type: true,
        maxMarks: true,
        maxIndividualMarks: true,
        maxGroupMarks: true,
        applicableGroups: { select: { groupId: true } },
        individualScores: { select: { studentId: true, marks: true } },
        groupScores: { select: { groupId: true, marks: true } },
      },
    }),
  ]);

  const quizIds = quizzes.map((quiz) => quiz.id);
  const attempts =
    quizIds.length === 0
      ? []
      : await prisma.quizAttempt.findMany({
          where: {
            quizId: { in: quizIds },
            isAuthoritative: true,
            disqualified: false,
            status: { in: ['submitted', 'auto_submitted'] },
            student: studentScope,
          },
          select: { quizId: true, studentId: true, score: true, maxScore: true },
        });

  const attemptPct = new Map<string, number>();
  const attemptMarks = new Map<string, { score: number; max: number }>();
  for (const attempt of attempts) {
    if (attempt.maxScore <= 0) continue;
    attemptPct.set(
      `${attempt.quizId}:${attempt.studentId}`,
      (attempt.score / attempt.maxScore) * 100,
    );
    const prev = attemptMarks.get(attempt.studentId) ?? { score: 0, max: 0 };
    prev.score += attempt.score;
    prev.max += attempt.maxScore;
    attemptMarks.set(attempt.studentId, prev);
  }

  const presentIds = new Set<string>();
  for (const session of sessions) {
    for (const record of session.records) presentIds.add(record.studentId);
  }
  const submittedIds = new Set<string>();
  for (const reflection of reflections) {
    for (const submission of reflection.submissions) {
      if (submission.completedAt != null) submittedIds.add(submission.studentId);
    }
  }
  const reflectionBundles = buildReflectionBundles(reflections);

  return {
    groups,
    quizzes,
    presentIds,
    submittedIds,
    reflectionBundles,
    attemptPct,
    attemptMarks,
    hasAttendance: sessions.length > 0,
    hasQuiz: quizzes.length > 0,
    hasReflection: reflections.length > 0,
    activityBundles: activities.map((activity) => ({
      type: activity.type,
      maxMarks: activity.maxMarks,
      maxIndividualMarks: activity.maxIndividualMarks,
      maxGroupMarks: activity.maxGroupMarks,
      applicableGroupIds: activity.applicableGroups.map((row) => row.groupId),
      individualByStudent: new Map(
        activity.individualScores.map((row) => [row.studentId, row.marks]),
      ),
      groupByGroup: new Map(activity.groupScores.map((row) => [row.groupId, row.marks])),
    })),
  };
}

async function runDailyScoreUpsert(ymd: string, courseId: string, groupsOnly: boolean) {
  const src = await loadDaySource(ymd, courseId);
  const date = istDateOnly(ymd);
  const today = istYmd();
  const prepared = src.groups.map((group) => {
    const members: Member[] = group.students.map((student) => ({
      id: student.id,
      name: studentLabel(student),
    }));
    const memberIds = members.map((member) => member.id);
    const activityApplicable = src.activityBundles.some((activity) =>
      activityApplies(activity, group.id),
    );
    const activityPendingFlag = activityPending(src.activityBundles, group.id, memberIds);
    const reflectionResolved = src.hasReflection
      ? resolveGroupReflectionPct(memberIds, src.reflectionBundles)
      : { score: null as number | null, pointsPending: false };
    const complete = scenarioIsComplete(src.hasAttendance, src.hasReflection);
    const weights = approvedWeights(src.hasQuiz, activityApplicable);
    const scenario = calculationScenario(src.hasQuiz, activityApplicable, complete);
    const quiz = src.hasQuiz
      ? quizPctIncludingZeros(
          memberIds,
          src.quizzes.map((quiz) => quiz.id),
          src.attemptPct,
        )
      : null;
    const attendance = src.hasAttendance ? attendancePct(memberIds, src.presentIds) : null;
    const reflection = reflectionResolved.score == null ? null : round1(reflectionResolved.score);
    const activity =
      activityApplicable && !activityPendingFlag
        ? mean(
            members.map(
              (member) => memberActivity(member.id, group.id, src.activityBundles)?.pct ?? 0,
            ),
          )
        : null;
    const components: ScoreComponents = {
      quiz: quiz == null ? null : round1(quiz),
      attendance: attendance == null ? null : round1(attendance),
      activity: activity == null ? null : round1(activity),
      reflection: reflection,
    };
    const dailyScore = activityPendingFlag ? null : weightedTotal(components, weights, complete);
    return {
      group,
      members,
      name: group.name,
      dailyScore,
      activityApplicable,
      pending: activityPendingFlag,
      activityPending: activityPendingFlag,
      reflectionPending: reflectionResolved.pointsPending,
      complete,
      weights,
      scenario,
      components,
      status: scoreStatus(dailyScore),
    };
  });
  const rankedGroups = assignRanks(prepared);
  const writes: Prisma.PrismaPromise<unknown>[] = [];

  for (const row of rankedGroups) {
    const finalizedAt = ymd < today && row.status !== 'pending' && row.complete ? new Date() : null;
    const groupData = {
      quizScore: row.components.quiz,
      attendanceScore: row.components.attendance,
      activityScore: row.components.activity,
      reflectionScore: row.components.reflection,
      quizWeight: row.weights.quiz,
      attendanceWeight: row.weights.attendance,
      activityWeight: row.weights.activity,
      reflectionWeight: row.weights.reflection,
      dailyScore: row.dailyScore,
      status: row.status,
      quizApplicable: src.hasQuiz,
      activityApplicable: row.activityApplicable,
      reflectionApplicable: src.hasReflection,
      attendanceApplicable: src.hasAttendance,
      activityPending: row.activityPending,
      reflectionPending: row.reflectionPending,
      calculationScenario: row.scenario,
      rank: row.rank,
      memberCount: row.members.length,
      finalizedAt,
    };
    writes.push(
      prisma.groupDailyPerformance.upsert({
        where: { groupId_date: { groupId: row.group.id, date } },
        create: { id: randomUUID(), groupId: row.group.id, date, ...groupData },
        update: groupData,
      }),
    );

    if (groupsOnly) continue;

    const studentPrepared = row.members.map((member) => {
      const quizMarks = src.attemptMarks.get(member.id);
      const quizScore = src.hasQuiz
        ? quizPctIncludingZeros(
            [member.id],
            src.quizzes.map((quiz) => quiz.id),
            src.attemptPct,
          )
        : null;
      const studentActivityApplicable = individualActivityApplicable(
        src.activityBundles,
        row.group.id,
      );
      const studentActivityPending = individualActivityPendingForMember(
        member.id,
        row.group.id,
        src.activityBundles,
      );
      const activity = studentActivityApplicable
        ? memberIndividualActivity(member.id, row.group.id, src.activityBundles)
        : null;
      const reflectionResolved = src.hasReflection
        ? resolveStudentReflectionScore(member.id, src.reflectionBundles)
        : { score: null, pointsPending: false, marks: null, max: null };
      const studentWeights = approvedWeights(src.hasQuiz, studentActivityApplicable);
      const studentScenario = calculationScenario(
        src.hasQuiz,
        studentActivityApplicable,
        row.complete,
      );
      const components: ScoreComponents = {
        quiz: quizScore == null ? null : round1(quizScore),
        attendance: src.hasAttendance ? (src.presentIds.has(member.id) ? 100 : 0) : null,
        activity: studentActivityPending || activity == null ? null : round1(activity.pct),
        reflection: reflectionResolved.score == null ? null : round1(reflectionResolved.score),
      };
      const dailyScore = studentActivityPending
        ? null
        : weightedTotal(components, studentWeights, row.complete);
      return {
        member,
        name: member.name,
        dailyScore,
        components,
        status: scoreStatus(dailyScore),
        quizMarks,
        activity,
        reflection: reflectionResolved,
        studentActivityApplicable,
        studentActivityPending,
        studentWeights,
        studentScenario,
      };
    });
    const rankedStudents = assignRanks(studentPrepared);
    for (const student of rankedStudents) {
      const studentData = {
        groupId: row.group.id,
        studentName: student.member.name,
        quizScore: student.components.quiz,
        quizMarks: student.quizMarks?.score ?? null,
        quizMax: student.quizMarks?.max ?? null,
        attendanceScore: student.components.attendance,
        activityScore: student.components.activity,
        activityMarks: student.activity?.marks ?? null,
        activityMax: student.activity?.max ?? null,
        reflectionScore: student.components.reflection,
        reflectionMarks: student.reflection.marks,
        reflectionMax: student.reflection.max,
        quizWeight: student.studentWeights.quiz,
        attendanceWeight: student.studentWeights.attendance,
        activityWeight: student.studentWeights.activity,
        reflectionWeight: student.studentWeights.reflection,
        dailyScore: student.dailyScore,
        status: student.status,
        quizApplicable: src.hasQuiz,
        activityApplicable: student.studentActivityApplicable,
        reflectionApplicable: src.hasReflection,
        attendanceApplicable: src.hasAttendance,
        activityPending: student.studentActivityPending,
        reflectionPending: student.reflection.pointsPending,
        calculationScenario: student.studentScenario,
        rank: student.rank,
        finalizedAt,
      };
      writes.push(
        prisma.studentDailyPerformance.upsert({
          where: { studentId_date: { studentId: student.member.id, date } },
          create: { id: randomUUID(), studentId: student.member.id, date, ...studentData },
          update: studentData,
        }),
      );
    }
  }

  if (writes.length > 0) {
    await prisma.$transaction(writes, DAILY_SCORE_TX);
  }
}

const inFlightDailyScoreUpserts = new Map<string, Promise<void>>();

export function upsertDailyScoresForDate(
  ymd: string,
  courseId: string,
  options?: { groupsOnly?: boolean },
) {
  const groupsOnly = options?.groupsOnly ?? false;
  const fullKey = `${courseId}:${ymd}:full`;
  const key = groupsOnly ? `${courseId}:${ymd}:groups` : fullKey;
  if (groupsOnly) {
    const fullUpsert = inFlightDailyScoreUpserts.get(fullKey);
    if (fullUpsert) return fullUpsert;
  }
  const existing = inFlightDailyScoreUpserts.get(key);
  if (existing) return existing;

  const task = runDailyScoreUpsert(ymd, courseId, groupsOnly).finally(() => {
    if (inFlightDailyScoreUpserts.get(key) === task) {
      inFlightDailyScoreUpserts.delete(key);
    }
  });
  inFlightDailyScoreUpserts.set(key, task);
  return task;
}

export function scheduleDailyScoreRefresh(ymd: string | Date | null | undefined, courseId: string) {
  const key =
    typeof ymd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ymd)
      ? ymd
      : ymd instanceof Date
        ? ymdFromDate(ymd)
        : null;
  if (!key) return;
  void upsertDailyScoresForDate(key, courseId)
    .then(() => {
      emitLeaderboardUpdated({ courseId, date: key });
    })
    .catch((err) => {
      console.error('daily score refresh failed', key, err);
    });
}

export async function listReportableYmds(untilYmd: string, courseId: string) {
  const window = await loadProgramWindow(courseId);
  const from = window.start ?? shiftYmd(untilYmd, -120);
  const to = [untilYmd, window.end ?? untilYmd].sort()[0]!;
  if (from > to) return [];
  const bounds = inclusiveDbBounds(from, to);
  const [sessions, quizzes, reflections, activities] = await Promise.all([
    prisma.attendanceSession.findMany({
      where: { courseId, date: { gte: bounds.start, lt: bounds.end } },
      select: { date: true },
    }),
    prisma.quiz.findMany({
      where: {
        courseId,
        scheduledDate: { gte: bounds.start, lt: bounds.end },
        status: { in: ['published', 'closed'] },
      },
      select: { scheduledDate: true },
    }),
    prisma.reflection.findMany({
      where: {
        courseId,
        scheduledDate: { gte: bounds.start, lt: bounds.end },
        status: { in: ['published', 'closed'] },
      },
      select: { scheduledDate: true },
    }),
    prisma.activity.findMany({
      where: {
        courseId,
        activityDate: { gte: bounds.start, lt: bounds.end },
        status: { not: 'draft' },
      },
      select: { activityDate: true },
    }),
  ]);
  const days = new Set<string>();
  for (const row of sessions) days.add(ymdFromDate(row.date));
  for (const row of quizzes) days.add(ymdFromDate(row.scheduledDate));
  for (const row of reflections) days.add(ymdFromDate(row.scheduledDate));
  for (const row of activities) days.add(ymdFromDate(row.activityDate));
  return [...days].filter((ymd) => ymd >= from && ymd <= to).sort((a, b) => (a < b ? 1 : -1));
}

/** Union of reportable days across selected courses (newest first). */
export async function listReportableYmdsForCourses(untilYmd: string, courseIds: string[]) {
  if (courseIds.length === 0) return [];
  if (courseIds.length === 1) return listReportableYmds(untilYmd, courseIds[0]!);
  const parts = await Promise.all(courseIds.map((id) => listReportableYmds(untilYmd, id)));
  return [...new Set(parts.flat())].sort((a, b) => (a < b ? 1 : -1));
}

async function ensureScoresForDates(ymds: string[], courseId: string, groupsOnly: boolean) {
  const queue = [...new Set(ymds)];
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < queue.length) {
      const ymd = queue[nextIndex++];
      if (ymd) await upsertDailyScoresForDate(ymd, courseId, { groupsOnly });
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, queue.length) }, () => worker()));
}

export function ensureDailyScoresForDates(ymds: string[], courseId: string) {
  return ensureScoresForDates(ymds, courseId, false);
}

export function ensureGroupDailyScoresForDates(ymds: string[], courseId: string) {
  return ensureScoresForDates(ymds, courseId, true);
}

function toGroupRow(row: PersistedGroupRow): GroupMatrixRow {
  const weights = {
    quiz: row.quizWeight,
    attendance: row.attendanceWeight,
    activity: row.activityWeight,
    reflection: row.reflectionWeight,
  };
  return {
    rank: row.rank,
    groupId: row.groupId,
    groupName: row.group.name,
    groupCode: row.group.code,
    mentorName: row.group.mentor?.name ?? null,
    memberCount: row.memberCount,
    attendance: metricCell(row.attendanceApplicable, false, row.attendanceScore),
    reflection: metricCell(row.reflectionApplicable, row.reflectionPending, row.reflectionScore),
    quiz: metricCell(row.quizApplicable, false, row.quizScore),
    activity: metricCell(row.activityApplicable, row.activityPending, row.activityScore),
    total: metricCell(true, row.status === 'pending', row.dailyScore),
    status: row.status,
    scenario: row.calculationScenario,
    weights,
  };
}

export async function loadGroupMatrix(
  page = 1,
  courseIdOrIds: string | string[],
): Promise<GroupMatrixPayload> {
  const courseIds = Array.isArray(courseIdOrIds) ? courseIdOrIds : [courseIdOrIds];
  const courseFilter = courseIds.length === 1 ? courseIds[0]! : { in: courseIds };
  const yesterday = shiftYmd(istYmd(), -1);
  const reportable = await listReportableYmdsForCourses(yesterday, courseIds);
  const sliced = sliceReportableDays(reportable, page, 3);
  await Promise.all(courseIds.map((courseId) => ensureDailyScoresForDates(sliced.ymds, courseId)));
  const days: GroupMatrixDay[] = [];
  for (const ymd of sliced.ymds) {
    const rows = await prisma.groupDailyPerformance.findMany({
      where: { date: istDateOnly(ymd), group: { courseId: courseFilter } },
      include: {
        group: { select: { name: true, code: true, mentor: { select: { name: true } } } },
      },
    });
    const ranked = [...rows].sort(
      (a, b) => (a.rank ?? 9999) - (b.rank ?? 9999) || a.group.name.localeCompare(b.group.name),
    );
    days.push({
      ymd,
      displayDate: displayDay(ymd),
      weekday: weekdayLong(ymd),
      quizConducted: ranked.some((row) => row.quizApplicable),
      activityConducted: ranked.some((row) => row.activityApplicable),
      groups: ranked.map((row) => toGroupRow(row)),
    });
  }
  return {
    page: sliced.page,
    pageCount: sliced.pageCount,
    totalDays: sliced.total,
    from: sliced.ymds.at(-1) ?? null,
    to: sliced.ymds[0] ?? null,
    days,
  };
}

export async function loadGroupMatrixDetail(
  groupId: string,
  courseIdOrIds: string | string[],
  dateYmd?: string,
): Promise<GroupDetailPayload> {
  const courseIds = Array.isArray(courseIdOrIds) ? courseIdOrIds : [courseIdOrIds];
  const group = await prisma.group.findFirst({
    where: { id: groupId, courseId: { in: courseIds } },
    select: {
      id: true,
      name: true,
      code: true,
      courseId: true,
      mentor: { select: { name: true } },
    },
  });
  if (!group) throw new AppError(404, 'Group not found');
  if (!group.courseId) throw new AppError(400, 'Group program is not configured');
  const courseId = group.courseId;
  const tabs = await listReportableYmds(istYmd(), courseId);
  const ymd = dateYmd && tabs.includes(dateYmd) ? dateYmd : tabs[0];
  if (!ymd) throw new AppError(404, 'No reportable days yet');
  await upsertDailyScoresForDate(ymd, courseId);
  const groupRow = await prisma.groupDailyPerformance.findUnique({
    where: { groupId_date: { groupId, date: istDateOnly(ymd) } },
    include: { group: { select: { name: true, code: true, mentor: { select: { name: true } } } } },
  });
  if (!groupRow) throw new AppError(404, 'No performance row for this group and date');
  const students = await prisma.studentDailyPerformance.findMany({
    where: { groupId, date: istDateOnly(ymd) },
    orderBy: [{ rank: 'asc' }, { studentName: 'asc' }],
  });
  const matrixRow = toGroupRow(groupRow);
  return {
    groupId: group.id,
    groupName: group.name,
    groupCode: group.code,
    mentorName: group.mentor?.name ?? null,
    memberCount: groupRow.memberCount,
    ymd,
    displayDate: displayDay(ymd),
    weekday: weekdayLong(ymd),
    dateTabs: tabs.map((tab) => ({
      ymd: tab,
      displayDate: displayDay(tab),
      weekday: weekdayLong(tab),
    })),
    quizConducted: groupRow.quizApplicable,
    activityConducted: groupRow.activityApplicable,
    summary: {
      attendance: matrixRow.attendance,
      reflection: matrixRow.reflection,
      quiz: matrixRow.quiz,
      activity: matrixRow.activity,
      total: matrixRow.total,
      status: matrixRow.status,
    },
    students: students.map((student) => ({
      rank: student.rank,
      studentId: student.studentId,
      studentName: student.studentName,
      attendance: metricCell(student.attendanceApplicable, false, student.attendanceScore),
      reflection: metricCell(
        student.reflectionApplicable,
        student.reflectionPending,
        student.reflectionScore,
      ),
      quiz: metricCell(student.quizApplicable, false, student.quizScore),
      quizMarks: student.quizMarks,
      quizMax: student.quizMax,
      activity: metricCell(
        student.activityApplicable,
        student.activityPending,
        student.activityScore,
      ),
      activityMarks: student.activityMarks,
      activityMax: student.activityMax,
      reflectionMarks: student.reflectionMarks,
      reflectionMax: student.reflectionMax,
      total: metricCell(true, student.status === 'pending', student.dailyScore),
      status: student.status,
    })),
    scenario: groupRow.calculationScenario,
    weights: {
      quiz: groupRow.quizWeight,
      attendance: groupRow.attendanceWeight,
      activity: groupRow.activityWeight,
      reflection: groupRow.reflectionWeight,
    },
  };
}

export async function groupMatrixExportRows(courseIdOrIds: string | string[]) {
  const courseIds = Array.isArray(courseIdOrIds) ? courseIdOrIds : [courseIdOrIds];
  const courseFilter = courseIds.length === 1 ? courseIds[0]! : { in: courseIds };
  const days = await listReportableYmdsForCourses(shiftYmd(istYmd(), -1), courseIds);
  await Promise.all(courseIds.map((courseId) => ensureDailyScoresForDates(days, courseId)));
  const rows: Record<string, unknown>[] = [];
  for (const ymd of [...days].reverse()) {
    const payload = await prisma.groupDailyPerformance.findMany({
      where: { date: istDateOnly(ymd), group: { courseId: courseFilter } },
      include: {
        group: { select: { name: true, code: true, mentor: { select: { name: true } } } },
      },
      orderBy: [{ rank: 'asc' }, { group: { name: 'asc' } }],
    });
    for (const row of payload) {
      const mapped = toGroupRow(row);
      rows.push({
        Date: displayDay(ymd),
        Rank: mapped.rank ?? '',
        Group: mapped.groupName,
        Code: mapped.groupCode,
        Mentor: mapped.mentorName ?? '',
        'Attendance %':
          mapped.attendance.kind === 'value' ? mapped.attendance.value : mapped.attendance.kind,
        'Reflection %':
          mapped.reflection.kind === 'value' ? mapped.reflection.value : mapped.reflection.kind,
        'Quiz %': mapped.quiz.kind === 'value' ? mapped.quiz.value : mapped.quiz.kind,
        'Activity %':
          mapped.activity.kind === 'value' ? mapped.activity.value : mapped.activity.kind,
        'Total %': mapped.total.kind === 'value' ? mapped.total.value : mapped.total.kind,
        Status: mapped.status,
      });
    }
  }
  return rows;
}

export async function groupMatrixDetailExportRows(
  groupId: string,
  dateYmd: string,
  courseIdOrIds: string | string[],
) {
  const detail = await loadGroupMatrixDetail(groupId, courseIdOrIds, dateYmd);
  return detail.students.map((student) => ({
    Date: detail.displayDate,
    Group: detail.groupName,
    Rank: student.rank ?? '',
    Student: student.studentName,
    'Attendance %':
      student.attendance.kind === 'value' ? student.attendance.value : student.attendance.kind,
    'Reflection %':
      student.reflection.kind === 'value' ? student.reflection.value : student.reflection.kind,
    'Quiz %': student.quiz.kind === 'value' ? student.quiz.value : student.quiz.kind,
    'Quiz marks': student.quizMarks ?? '',
    'Quiz max': student.quizMax ?? '',
    'Activity %':
      student.activity.kind === 'value' ? student.activity.value : student.activity.kind,
    'Activity marks': student.activityMarks ?? '',
    'Activity max': student.activityMax ?? '',
    'Reflection marks': student.reflectionMarks ?? '',
    'Reflection max': student.reflectionMax ?? '',
    'Total %': student.total.kind === 'value' ? student.total.value : student.total.kind,
    Status: student.status,
  }));
}

export async function heatmapStoreRows(from: string, to: string, courseId: string) {
  await ensureDailyScoresForDates(ymdsInclusive(from, to), courseId);
  return prisma.groupDailyPerformance.findMany({
    where: {
      date: { gte: istDateOnly(from), lt: istDateOnly(shiftYmd(to, 1)) },
      group: { courseId },
    },
    include: { group: { select: { id: true, name: true } } },
  });
}
