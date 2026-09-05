import { prisma } from './prisma.js';
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
} from './activity-caps.js';
import { computeLiveScore } from './attempt-lifecycle.js';
import { istYmd, ymdDayBounds } from './ist-date.js';
import { emitLeaderboardUpdated } from '../socket/emitter.js';
import {
  assignRanks,
  overallAsOfEndOfDay,
  rankGroupsByPercentage,
  rankIndividualsByPercentage,
  scorePercentage,
  type OverallAsOf,
} from './leaderboard-math.js';
import { LEADERBOARD_ATTEMPT_STATUSES } from './resolve-quiz.js';

function courseFilter(courseId?: string) {
  return courseId ? { courseId } : {};
}

export {
  ALL_QUIZZES_ID,
  assignRanks,
  compareGroupsByPercentage,
  compareIndividualsByPercentage,
  groupMemberBoardPoints,
  isAllQuizzesQuery,
  overallAsOfEndOfDay,
  rankGroupsByPercentage,
  rankIndividualsByPercentage,
  scorePercentage,
} from './leaderboard-math.js';
export type { OverallAsOf } from './leaderboard-math.js';

type Ranked = { rank: number; score: number; [k: string]: unknown };

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

function compareTieBreakAt(a: number | null, b: number | null) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function latestTieBreakAt(values: (number | null)[]) {
  const timestamps = values.filter((value): value is number => value !== null);
  return timestamps.length > 0 ? Math.max(...timestamps) : null;
}

function compareIndividuals<
  T extends {
    attempted: boolean;
    score: number;
    tieBreakAt: number | null;
    fullName: string;
    studentId: string;
  },
>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  const bySubmissionTime = compareTieBreakAt(a.tieBreakAt, b.tieBreakAt);
  if (bySubmissionTime !== 0) return bySubmissionTime;
  const byName = a.fullName.localeCompare(b.fullName);
  if (byName !== 0) return byName;
  return a.studentId.localeCompare(b.studentId);
}

function compareGroups<
  T extends {
    attempted: boolean;
    score: number;
    tieBreakAt: number | null;
    groupName: string;
    groupId: string;
  },
>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  const bySubmissionTime = compareTieBreakAt(a.tieBreakAt, b.tieBreakAt);
  if (bySubmissionTime !== 0) return bySubmissionTime;
  const byName = a.groupName.localeCompare(b.groupName);
  if (byName !== 0) return byName;
  return a.groupId.localeCompare(b.groupId);
}

const submittedStatuses = ['submitted', 'auto_submitted'] as const;

const attemptInclude = {
  student: { include: { group: true, specialization: true } },
  responses: true,
} as const;

function attemptScore(
  status: string,
  score: number,
  responses: { isCorrect: boolean; marks: number }[],
) {
  if (status === 'in_progress') return computeLiveScore(responses);
  return score;
}

export async function publishedQuizCount(courseId: string) {
  return prisma.quiz.count({
    where: { courseId, status: { in: ['published', 'closed'] } },
  });
}

function quizQuestionMax(questions: { marks: number }[]) {
  return questions.reduce((sum, q) => sum + q.marks, 0);
}

export async function latestDailyUpdate(quizId: string) {
  return latestDailyUpdateForQuizzes([quizId]);
}

export async function latestDailyUpdateForQuizzes(quizIds: string[]) {
  if (quizIds.length === 0) return null;
  const latest = await prisma.quizAttempt.findFirst({
    where: {
      quizId: { in: quizIds },
      isAuthoritative: true,
      disqualified: false,
      status: { in: [...LEADERBOARD_ATTEMPT_STATUSES] },
    },
    orderBy: { updatedAt: 'desc' },
    select: { updatedAt: true, submittedAt: true },
  });
  return latest?.submittedAt ?? latest?.updatedAt ?? null;
}

export async function publishedQuizzesOnDay(ymd = istYmd(), courseId: string) {
  const { start, end } = ymdDayBounds(ymd);
  return prisma.quiz.findMany({
    where: {
      courseId,
      status: { in: ['published', 'closed'] },
      scheduledDate: { gte: start, lt: end },
    },
    select: {
      id: true,
      name: true,
      countsForGroupLeaderboard: true,
      dailyLeaderboardVisible: true,
      dailyGroupLeaderboardVisible: true,
      questions: { where: { active: true }, select: { marks: true } },
    },
    orderBy: { startsAt: 'asc' },
  });
}

type DailyAttemptStudent = {
  id: string;
  fullName: string | null;
  email: string;
  groupId: string | null;
  group: { name: string } | null;
  specializationId: string | null;
  specialization: { name: string } | null;
};

function dailyIndividualFromAttempts(
  attempts: {
    student: DailyAttemptStudent;
    status: string;
    score: number;
    maxScore: number;
    submittedAt: Date | null;
    responses: { isCorrect: boolean; marks: number }[];
  }[],
  total: number,
) {
  const byStudent = new Map<
    string,
    {
      student: DailyAttemptStudent;
      score: number;
      status: string;
      tieBreakAt: number | null;
    }
  >();
  for (const a of attempts) {
    const s = a.student;
    const existing = byStudent.get(s.id);
    const nextScore = (existing?.score ?? 0) + attemptScore(a.status, a.score, a.responses);
    const nextStatus =
      a.status === 'in_progress' || existing?.status === 'in_progress' ? 'in_progress' : a.status;
    byStudent.set(s.id, {
      student: s,
      score: nextScore,
      status: nextStatus,
      tieBreakAt: latestTieBreakAt([
        existing?.tieBreakAt ?? null,
        a.submittedAt?.getTime() ?? null,
      ]),
    });
  }
  const rows = [...byStudent.values()].map(({ student: s, score, status, tieBreakAt }) => ({
    studentId: s.id,
    fullName: displayName(s.fullName, s.email),
    email: s.email,
    groupId: s.groupId,
    groupName: s.group?.name ?? null,
    specializationId: s.specializationId,
    specializationName: s.specialization?.name ?? null,
    score,
    attempted: true,
    tieBreakAt,
    maxScore: total,
    total,
    percentage: scorePercentage(score, total),
    status,
  }));
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

async function dailyAttemptsForQuizIds(quizIds: string[], courseId?: string) {
  if (quizIds.length === 0) return [];
  return prisma.quizAttempt.findMany({
    where: {
      quizId: { in: quizIds },
      isAuthoritative: true,
      disqualified: false,
      status: { in: [...LEADERBOARD_ATTEMPT_STATUSES] },
      student: { isActive: true, isGhost: false, ...courseFilter(courseId) },
    },
    include: attemptInclude,
  });
}

export async function dailyIndividual(quizId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      courseId: true,
      questions: { where: { active: true }, select: { marks: true } },
    },
  });
  const total = quiz ? quizQuestionMax(quiz.questions) : 0;
  const attempts = await dailyAttemptsForQuizIds([quizId], quiz?.courseId ?? undefined);
  return dailyIndividualFromAttempts(attempts, total);
}

export async function dailyIndividualAll(courseId: string, ymd = istYmd()) {
  const quizzes = await publishedQuizzesOnDay(ymd, courseId);
  const total = quizzes.reduce((sum, q) => sum + quizQuestionMax(q.questions), 0);
  const attempts = await dailyAttemptsForQuizIds(
    quizzes.map((q) => q.id),
    courseId,
  );
  return {
    quizzes,
    rows: dailyIndividualFromAttempts(attempts, total),
  };
}

async function dailyGroupFromIndividuals(
  individuals: Awaited<ReturnType<typeof dailyIndividual>>,
  perMemberQuizMax: number,
  courseId: string,
) {
  const groups = await prisma.group.findMany({
    where: { active: true, courseId },
    include: {
      _count: { select: { students: { where: { isActive: true, isGhost: false, courseId } } } },
    },
  });
  const totals = groups
    .map((g) => {
      const members = individuals.filter((r) => r.groupId === g.id);
      const attemptedCount = members.length;
      const score = members.reduce((sum, m) => sum + m.score, 0);
      const total = g._count.students * perMemberQuizMax;
      return {
        groupId: g.id,
        groupName: g.name,
        memberCount: g._count.students,
        attemptedCount,
        attempted: attemptedCount > 0,
        score,
        total,
        percentage: scorePercentage(score, total),
        tieBreakAt: latestTieBreakAt(members.map((member) => member.tieBreakAt)),
      };
    })
    .filter((g) => g.attempted);
  return rankGroupsByPercentage(totals);
}

export async function dailyGroup(quizId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      courseId: true,
      countsForGroupLeaderboard: true,
      questions: { where: { active: true }, select: { marks: true } },
    },
  });
  if (!quiz?.courseId) return [];
  if (!quiz.countsForGroupLeaderboard) return [];
  const individuals = await dailyIndividual(quizId);
  const quizMax = quizQuestionMax(quiz.questions);
  return dailyGroupFromIndividuals(individuals, quizMax, quiz.courseId);
}

export async function dailyGroupAll(courseId: string, ymd = istYmd()) {
  const quizzes = await publishedQuizzesOnDay(ymd, courseId);
  const groupQuizzes = quizzes.filter((q) => q.countsForGroupLeaderboard);
  if (groupQuizzes.length === 0)
    return { quizzes, rows: [] as Awaited<ReturnType<typeof dailyGroup>> };
  const perMemberQuizMax = groupQuizzes.reduce((sum, q) => sum + quizQuestionMax(q.questions), 0);
  const attempts = await dailyAttemptsForQuizIds(
    groupQuizzes.map((q) => q.id),
    courseId,
  );
  const individuals = dailyIndividualFromAttempts(attempts, perMemberQuizMax);
  const rows = await dailyGroupFromIndividuals(individuals, perMemberQuizMax, courseId);
  return { quizzes, rows };
}

const OVERALL_TTL_MS = 30_000;
const overallIndividualCaches = new Map<
  string,
  { at: number; rows: Awaited<ReturnType<typeof computeOverallIndividual>> }
>();

export function invalidateOverallIndividualCache(courseId?: string) {
  if (courseId) {
    overallIndividualCaches.delete(courseId);
    emitLeaderboardUpdated({ courseId, period: 'overall', kind: 'individual' });
  } else {
    overallIndividualCaches.clear();
  }
}

export async function overallBoardsToday(courseId: string, groupId?: string) {
  return overallBoardsAsOf(overallAsOfEndOfDay(istYmd(), courseId, groupId));
}

/** Merge per-course overall boards; each row keeps its own course quizCount. */
export async function overallAcrossCourses(courseIds: string[]) {
  const parts = await Promise.all(
    courseIds.map(async (courseId) => {
      const [boards, quizCount] = await Promise.all([
        overallBoardsToday(courseId),
        publishedQuizCount(courseId),
      ]);
      return {
        individuals: boards.individuals.map((row) => ({ ...row, courseId, quizCount })),
        groups: boards.groups.map((row) => ({ ...row, courseId, quizCount })),
        quizCount,
      };
    }),
  );
  return {
    individuals: rankIndividualsByPercentage(parts.flatMap((part) => part.individuals)),
    groups: rankGroupsByPercentage(parts.flatMap((part) => part.groups)),
    quizCount: courseIds.length === 1 ? (parts[0]?.quizCount ?? 0) : null,
  };
}

export async function dailyIndividualAcrossCourses(courseIds: string[], ymd = istYmd()) {
  const parts = await Promise.all(courseIds.map((courseId) => dailyIndividualAll(courseId, ymd)));
  const quizzes = parts.flatMap((part) => part.quizzes);
  const rows = rankIndividualsByPercentage(
    parts.flatMap((part, index) =>
      part.rows.map((row) => ({ ...row, courseId: courseIds[index]! })),
    ),
  );
  return { quizzes, rows };
}

export async function dailyGroupAcrossCourses(courseIds: string[], ymd = istYmd()) {
  const parts = await Promise.all(courseIds.map((courseId) => dailyGroupAll(courseId, ymd)));
  const quizzes = parts.flatMap((part) => part.quizzes);
  const rows = rankGroupsByPercentage(
    parts.flatMap((part, index) =>
      part.rows.map((row) => ({ ...row, courseId: courseIds[index]! })),
    ),
  );
  return { quizzes, rows };
}

function eventDateFilter(asOf?: OverallAsOf) {
  if (!asOf) return undefined;
  if (asOf.eventStart) return { gte: asOf.eventStart, lt: asOf.eventEnd };
  return { lt: asOf.eventEnd };
}

async function computeOverallIndividual(asOf: OverallAsOf) {
  const studentWhere = {
    isActive: true,
    isGhost: false,
    courseId: asOf.courseId,
    ...(asOf.groupId ? { groupId: asOf.groupId } : {}),
    createdAt: { lt: asOf.studentCreatedBefore },
  };
  const eventDate = eventDateFilter(asOf);
  const courseFilter = { courseId: asOf.courseId };

  const [students, attempts, activityScores, reflectionSubmissions] = await Promise.all([
    prisma.student.findMany({
      where: studentWhere,
      include: { group: true, specialization: true },
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        disqualified: false,
        status: { in: [...submittedStatuses] },
        quiz: {
          ...courseFilter,
          status: { in: ['published', 'closed'] },
          ...(eventDate ? { scheduledDate: eventDate } : {}),
        },
        student: { isGhost: false, courseId: asOf.courseId },
      },
      select: {
        studentId: true,
        score: true,
        submittedAt: true,
        quiz: { select: { countsForGroupLeaderboard: true } },
      },
    }),
    prisma.individualActivityScore.findMany({
      where: {
        activity: {
          ...courseFilter,
          type: { in: ['individual', 'both'] },
          countsForLeaderboard: true,
          ...(eventDate ? { activityDate: eventDate } : {}),
        },
        student: { isActive: true, isGhost: false, courseId: asOf.courseId },
      },
      select: { studentId: true, marks: true, updatedAt: true },
    }),
    prisma.reflectionSubmission.findMany({
      where: {
        completedAt: { not: null },
        points: { not: null },
        reflection: {
          ...courseFilter,
          status: { in: ['published', 'closed'] },
          ...(eventDate ? { scheduledDate: eventDate } : {}),
        },
        student: { isActive: true, isGhost: false, courseId: asOf.courseId },
      },
      select: { studentId: true, points: true, submittedAt: true },
    }),
  ]);

  const quizByStudent = new Map<
    string,
    { score: number; groupScore: number; quizzesAttempted: number; tieBreakAt: number | null }
  >();
  for (const a of attempts) {
    const existing = quizByStudent.get(a.studentId);
    quizByStudent.set(a.studentId, {
      score: (existing?.score ?? 0) + a.score,
      groupScore: (existing?.groupScore ?? 0) + (a.quiz.countsForGroupLeaderboard ? a.score : 0),
      quizzesAttempted: (existing?.quizzesAttempted ?? 0) + 1,
      tieBreakAt: latestTieBreakAt([
        existing?.tieBreakAt ?? null,
        a.submittedAt?.getTime() ?? null,
      ]),
    });
  }

  const activityByStudent = new Map<string, { score: number; tieBreakAt: number }>();
  for (const s of activityScores) {
    const existing = activityByStudent.get(s.studentId);
    activityByStudent.set(s.studentId, {
      score: (existing?.score ?? 0) + s.marks,
      tieBreakAt: Math.max(existing?.tieBreakAt ?? 0, s.updatedAt.getTime()),
    });
  }

  const reflectionByStudent = new Map<string, { score: number; tieBreakAt: number }>();
  for (const submission of reflectionSubmissions) {
    const existing = reflectionByStudent.get(submission.studentId);
    reflectionByStudent.set(submission.studentId, {
      score: (existing?.score ?? 0) + (submission.points ?? 0),
      tieBreakAt: Math.max(existing?.tieBreakAt ?? 0, submission.submittedAt.getTime()),
    });
  }

  const rows = students.map((s) => {
    const quizAgg = quizByStudent.get(s.id);
    const activityAgg = activityByStudent.get(s.id);
    const reflectionAgg = reflectionByStudent.get(s.id);
    const quizPoints = quizAgg?.score ?? 0;
    const groupQuizPoints = quizAgg?.groupScore ?? 0;
    const activityPoints = activityAgg?.score ?? 0;
    const reflectionPoints = reflectionAgg?.score ?? 0;
    const score = quizPoints + activityPoints + reflectionPoints;
    const attempted =
      Boolean(quizAgg) || activityByStudent.has(s.id) || reflectionByStudent.has(s.id);
    return {
      studentId: s.id,
      fullName: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      specializationId: s.specializationId,
      specializationName: s.specialization?.name ?? null,
      quizPoints,
      groupQuizPoints,
      activityPoints,
      reflectionPoints,
      score,
      attempted,
      tieBreakAt: latestTieBreakAt([
        quizAgg?.tieBreakAt ?? null,
        activityAgg?.tieBreakAt ?? null,
        reflectionAgg?.tieBreakAt ?? null,
      ]),
      quizzesAttempted: quizAgg?.quizzesAttempted ?? 0,
    };
  });
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

export async function overallIndividual(courseId: string) {
  const cached = overallIndividualCaches.get(courseId);
  if (cached && Date.now() - cached.at < OVERALL_TTL_MS) {
    return cached.rows;
  }
  const rows = await computeOverallIndividual(overallAsOfEndOfDay(istYmd(), courseId));
  overallIndividualCaches.set(courseId, { at: Date.now(), rows });
  return rows;
}

export async function overallIndividualAsOf(asOf: OverallAsOf) {
  if (!asOf.courseId) throw new Error('courseId is required for overallIndividualAsOf');
  return computeOverallIndividual(asOf);
}

async function computeOverallGroup(
  individuals: Awaited<ReturnType<typeof computeOverallIndividual>>,
  asOf?: OverallAsOf,
) {
  const eventDate = eventDateFilter(asOf);
  const courseId = asOf?.courseId;
  const [groups, groupActivityScores] = await Promise.all([
    prisma.group.findMany({
      where: {
        active: true,
        ...(courseId ? { courseId } : {}),
        ...(asOf?.groupId ? { id: asOf.groupId } : {}),
      },
    }),
    prisma.groupActivityScore.findMany({
      where: {
        activity: {
          ...(courseId ? { courseId } : {}),
          type: { in: ['group', 'both'] },
          countsForLeaderboard: true,
          ...(eventDate ? { activityDate: eventDate } : {}),
        },
        group: {
          active: true,
          ...(courseId ? { courseId } : {}),
          ...(asOf?.groupId ? { id: asOf.groupId } : {}),
        },
      },
      select: { groupId: true, marks: true, updatedAt: true },
    }),
  ]);

  const activityByGroup = new Map<string, { score: number; tieBreakAt: number }>();
  for (const s of groupActivityScores) {
    const existing = activityByGroup.get(s.groupId);
    activityByGroup.set(s.groupId, {
      score: (existing?.score ?? 0) + s.marks,
      tieBreakAt: Math.max(existing?.tieBreakAt ?? 0, s.updatedAt.getTime()),
    });
  }

  const totals = groups.map((g) => {
    const members = individuals.filter((r) => r.groupId === g.id);
    const groupActivity = activityByGroup.get(g.id);
    // Quiz slice that counts toward group boards only.
    const quizPoints = members.reduce((sum, m) => sum + m.groupQuizPoints, 0);
    // Member contribution: group-counting quizzes + individual activity marks.
    const memberPoints = members.reduce(
      (sum, m) => sum + m.groupQuizPoints + m.activityPoints + m.reflectionPoints,
      0,
    );
    // Group activity marks stay on the group only — not added to any student.
    const activityPoints = groupActivity?.score ?? 0;
    const attemptedCount = members.filter((m) => m.attempted).length;
    const score = memberPoints + activityPoints;
    return {
      groupId: g.id,
      groupName: g.name,
      memberCount: members.length,
      attemptedCount,
      attempted: attemptedCount > 0 || activityByGroup.has(g.id),
      quizPoints,
      memberPoints,
      activityPoints,
      score,
      tieBreakAt: latestTieBreakAt([
        ...members.map((member) => member.tieBreakAt),
        groupActivity?.tieBreakAt ?? null,
      ]),
    };
  });
  totals.sort(compareGroups);
  return assignRanks(totals);
}

export async function overallGroup(courseId: string) {
  const asOf = overallAsOfEndOfDay(istYmd(), courseId);
  return computeOverallGroup(await overallIndividual(courseId), asOf);
}

export async function overallGroupAsOf(asOf: OverallAsOf) {
  return computeOverallGroup(await overallIndividualAsOf(asOf), asOf);
}

type AsOfActivityMax = {
  type: Parameters<typeof activityHasIndividual>[0];
  maxMarks: number;
  maxIndividualMarks: number | null;
  maxGroupMarks: number | null;
  groupIds: string[];
};

type AsOfMaxima = {
  quizMaxAll: number;
  quizMaxGroup: number;
  activities: AsOfActivityMax[];
};

function activityAppliesToGroup(groupIds: string[], groupId: string | null) {
  if (groupIds.length === 0) return true;
  return groupId != null && groupIds.includes(groupId);
}

async function loadAsOfMaxima(asOf: OverallAsOf): Promise<AsOfMaxima> {
  const eventDate = eventDateFilter(asOf);
  const courseFilter = asOf.courseId ? { courseId: asOf.courseId } : {};
  const [quizzes, activities] = await Promise.all([
    prisma.quiz.findMany({
      where: {
        ...courseFilter,
        status: { in: ['published', 'closed'] },
        ...(eventDate ? { scheduledDate: eventDate } : {}),
      },
      select: {
        countsForGroupLeaderboard: true,
        questions: { where: { active: true }, select: { marks: true } },
      },
    }),
    prisma.activity.findMany({
      where: {
        ...courseFilter,
        countsForLeaderboard: true,
        ...(eventDate ? { activityDate: eventDate } : {}),
      },
      select: {
        type: true,
        maxMarks: true,
        maxIndividualMarks: true,
        maxGroupMarks: true,
        applicableGroups: { select: { groupId: true } },
      },
    }),
  ]);

  const quizMarks = (questions: { marks: number }[]) =>
    questions.reduce((sum, q) => sum + q.marks, 0);
  return {
    quizMaxAll: quizzes.reduce((sum, q) => sum + quizMarks(q.questions), 0),
    quizMaxGroup: quizzes
      .filter((q) => q.countsForGroupLeaderboard)
      .reduce((sum, q) => sum + quizMarks(q.questions), 0),
    activities: activities.map((a) => ({
      type: a.type,
      maxMarks: a.maxMarks,
      maxIndividualMarks: a.maxIndividualMarks,
      maxGroupMarks: a.maxGroupMarks,
      groupIds: a.applicableGroups.map((g) => g.groupId),
    })),
  };
}

function individualMaxTotal(groupId: string | null, maxima: AsOfMaxima) {
  let activityTotal = 0;
  for (const activity of maxima.activities) {
    if (
      !activityHasIndividual(activity.type) ||
      !activityAppliesToGroup(activity.groupIds, groupId)
    )
      continue;
    activityTotal += individualMax(activity);
  }
  return maxima.quizMaxAll + activityTotal;
}

function groupMaxTotal(groupId: string, members: number, maxima: AsOfMaxima) {
  let individualActivityTotal = 0;
  let groupActivityTotal = 0;
  for (const activity of maxima.activities) {
    if (!activityAppliesToGroup(activity.groupIds, groupId)) continue;
    if (activityHasIndividual(activity.type)) individualActivityTotal += individualMax(activity);
    if (activityHasGroup(activity.type)) groupActivityTotal += groupMax(activity);
  }
  return members * (maxima.quizMaxGroup + individualActivityTotal) + groupActivityTotal;
}

export async function overallBoardsAsOf(asOf: OverallAsOf) {
  if (!asOf.courseId) throw new Error('courseId is required for overallBoardsAsOf');
  const [individuals, maxima] = await Promise.all([
    overallIndividualAsOf(asOf),
    loadAsOfMaxima(asOf),
  ]);
  const groups = await computeOverallGroup(individuals, asOf);
  const individualsOut = individuals.map((row) => {
    const total = individualMaxTotal(row.groupId, maxima);
    return { ...row, total, percentage: scorePercentage(row.score, total) };
  });
  const groupsOut = rankGroupsByPercentage(
    groups.map((row) => {
      const total = groupMaxTotal(row.groupId, row.memberCount, maxima);
      return { ...row, total, percentage: scorePercentage(row.score, total) };
    }),
  );
  return { individuals: individualsOut, groups: groupsOut };
}

export type RankedRow = Ranked;
