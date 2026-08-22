import { prisma } from './prisma.js';
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
} from './activity-caps.js';
import { computeLiveScore } from './attempt-lifecycle.js';
import { LEADERBOARD_ATTEMPT_STATUSES } from './resolve-quiz.js';

type Ranked = { rank: number; score: number; [k: string]: unknown };

export function assignRanks<T extends { score: number }>(rows: T[]): (T & { rank: number })[] {
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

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

function compareGroupsByPercentage<
  T extends {
    attempted: boolean;
    percentage: number | null;
    tieBreakAt: number | null;
    groupName: string;
    groupId: string;
  },
>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  const aPct = a.percentage ?? -1;
  const bPct = b.percentage ?? -1;
  if (bPct !== aPct) return bPct - aPct;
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

export async function publishedQuizCount() {
  return prisma.quiz.count({ where: { status: { in: ['published', 'closed'] } } });
}

export async function latestDailyUpdate(quizId: string) {
  const latest = await prisma.quizAttempt.findFirst({
    where: {
      quizId,
      isAuthoritative: true,
      status: { in: [...LEADERBOARD_ATTEMPT_STATUSES] },
    },
    orderBy: { updatedAt: 'desc' },
    select: { updatedAt: true, submittedAt: true },
  });
  return latest?.submittedAt ?? latest?.updatedAt ?? null;
}

export async function dailyIndividual(quizId: string) {
  const attempts = await prisma.quizAttempt.findMany({
    where: {
      quizId,
      isAuthoritative: true,
      status: { in: [...LEADERBOARD_ATTEMPT_STATUSES] },
      student: { isActive: true, isGhost: false },
    },
    include: attemptInclude,
  });

  const rows = attempts.map((a) => {
    const s = a.student;
    return {
      studentId: s.id,
      fullName: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      specializationId: s.specializationId,
      specializationName: s.specialization?.name ?? null,
      score: attemptScore(a.status, a.score, a.responses),
      attempted: true,
      tieBreakAt: a.submittedAt?.getTime() ?? null,
      maxScore: a.maxScore,
      status: a.status,
    };
  });
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

export async function dailyGroup(quizId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: { countsForGroupLeaderboard: true },
  });
  if (quiz && !quiz.countsForGroupLeaderboard) return [];
  const individuals = await dailyIndividual(quizId);
  const groups = await prisma.group.findMany({
    where: { active: true },
    include: { _count: { select: { students: { where: { isActive: true, isGhost: false } } } } },
  });
  const totals = groups
    .map((g) => {
      const members = individuals.filter((r) => r.groupId === g.id);
      const attemptedCount = members.length;
      return {
        groupId: g.id,
        groupName: g.name,
        memberCount: g._count.students,
        attemptedCount,
        attempted: attemptedCount > 0,
        score: members.reduce((sum, m) => sum + m.score, 0),
        tieBreakAt: latestTieBreakAt(members.map((member) => member.tieBreakAt)),
      };
    })
    .filter((g) => g.attempted);
  totals.sort(compareGroups);
  return assignRanks(totals);
}

const OVERALL_TTL_MS = 30_000;
let overallIndividualCache: {
  at: number;
  rows: Awaited<ReturnType<typeof computeOverallIndividual>>;
} | null = null;

export function invalidateOverallIndividualCache() {
  overallIndividualCache = null;
}

export type OverallAsOf = {
  eventEnd: Date;
  eventStart?: Date;
  studentCreatedBefore: Date;
  groupId?: string;
};

function eventDateFilter(asOf?: OverallAsOf) {
  if (!asOf) return undefined;
  if (asOf.eventStart) return { gte: asOf.eventStart, lt: asOf.eventEnd };
  return { lt: asOf.eventEnd };
}

async function computeOverallIndividual(asOf?: OverallAsOf) {
  const studentWhere = {
    isActive: true,
    isGhost: false,
    ...(asOf?.groupId ? { groupId: asOf.groupId } : {}),
    ...(asOf ? { createdAt: { lt: asOf.studentCreatedBefore } } : {}),
  };
  const eventDate = eventDateFilter(asOf);

  const [students, attempts, activityScores] = await Promise.all([
    prisma.student.findMany({
      where: studentWhere,
      include: { group: true, specialization: true },
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        status: { in: [...submittedStatuses] },
        quiz: {
          status: { in: ['published', 'closed'] },
          ...(eventDate ? { scheduledDate: eventDate } : {}),
        },
        student: { isGhost: false },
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
          type: { in: ['individual', 'both'] },
          countsForLeaderboard: true,
          ...(eventDate ? { activityDate: eventDate } : {}),
        },
        student: { isActive: true, isGhost: false },
      },
      select: { studentId: true, marks: true, updatedAt: true },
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

  const rows = students.map((s) => {
    const quizAgg = quizByStudent.get(s.id);
    const activityAgg = activityByStudent.get(s.id);
    const quizPoints = quizAgg?.score ?? 0;
    const groupQuizPoints = quizAgg?.groupScore ?? 0;
    const activityPoints = activityAgg?.score ?? 0;
    const score = quizPoints + activityPoints;
    const attempted = Boolean(quizAgg) || activityByStudent.has(s.id);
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
      score,
      attempted,
      tieBreakAt: latestTieBreakAt([quizAgg?.tieBreakAt ?? null, activityAgg?.tieBreakAt ?? null]),
      quizzesAttempted: quizAgg?.quizzesAttempted ?? 0,
    };
  });
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

export async function overallIndividual() {
  if (overallIndividualCache && Date.now() - overallIndividualCache.at < OVERALL_TTL_MS) {
    return overallIndividualCache.rows;
  }
  const rows = await computeOverallIndividual();
  overallIndividualCache = { at: Date.now(), rows };
  return rows;
}

export async function overallIndividualAsOf(asOf: OverallAsOf) {
  return computeOverallIndividual(asOf);
}

async function computeOverallGroup(
  individuals: Awaited<ReturnType<typeof computeOverallIndividual>>,
  asOf?: OverallAsOf,
) {
  const eventDate = eventDateFilter(asOf);
  const [groups, groupActivityScores] = await Promise.all([
    prisma.group.findMany({
      where: { active: true, ...(asOf?.groupId ? { id: asOf.groupId } : {}) },
    }),
    prisma.groupActivityScore.findMany({
      where: {
        activity: {
          type: { in: ['group', 'both'] },
          countsForLeaderboard: true,
          ...(eventDate ? { activityDate: eventDate } : {}),
        },
        group: { active: true, ...(asOf?.groupId ? { id: asOf.groupId } : {}) },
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
    const memberPoints = members.reduce((sum, m) => sum + m.groupQuizPoints + m.activityPoints, 0);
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

export async function overallGroup() {
  return computeOverallGroup(await overallIndividual());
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
  const [quizzes, activities] = await Promise.all([
    prisma.quiz.findMany({
      where: { status: { in: ['published', 'closed'] }, ...(eventDate ? { scheduledDate: eventDate } : {}) },
      select: {
        countsForGroupLeaderboard: true,
        questions: { where: { active: true }, select: { marks: true } },
      },
    }),
    prisma.activity.findMany({
      where: { countsForLeaderboard: true, ...(eventDate ? { activityDate: eventDate } : {}) },
      select: {
        type: true,
        maxMarks: true,
        maxIndividualMarks: true,
        maxGroupMarks: true,
        applicableGroups: { select: { groupId: true } },
      },
    }),
  ]);

  const quizMarks = (questions: { marks: number }[]) => questions.reduce((sum, q) => sum + q.marks, 0);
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
    if (!activityHasIndividual(activity.type) || !activityAppliesToGroup(activity.groupIds, groupId)) continue;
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
  const [individuals, maxima] = await Promise.all([
    overallIndividualAsOf(asOf),
    loadAsOfMaxima(asOf),
  ]);
  const groups = await computeOverallGroup(individuals, asOf);
  const individualsOut = individuals.map((row) => ({
    ...row,
    total: individualMaxTotal(row.groupId, maxima),
  }));
  const groupsOut = assignRanks(
    groups
      .map((row) => {
        const total = groupMaxTotal(row.groupId, row.memberCount, maxima);
        const percentage = total > 0 ? Math.round((row.score / total) * 100) : null;
        return { ...row, total, percentage };
      })
      .sort(compareGroupsByPercentage),
  );
  return { individuals: individualsOut, groups: groupsOut };
}

export type RankedRow = Ranked;
