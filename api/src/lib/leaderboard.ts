import { prisma } from './prisma.js';
import { computeLiveScore } from './attempt-lifecycle.js';
import { LEADERBOARD_ATTEMPT_STATUSES } from './resolve-quiz.js';

type Ranked = { rank: number; score: number; [k: string]: unknown };

export function assignRanks<T extends { score: number }>(rows: T[]): (T & { rank: number })[] {
  let lastScore: number | null = null;
  let lastRank = 0;
  return rows.map((row) => {
    if (lastScore === null || row.score !== lastScore) {
      lastRank += 1;
      lastScore = row.score;
    }
    return { ...row, rank: lastRank };
  });
}

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

function compareIndividuals<T extends { attempted: boolean; score: number; fullName: string; studentId: string }>(
  a: T,
  b: T,
) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  const byName = a.fullName.localeCompare(b.fullName);
  if (byName !== 0) return byName;
  return a.studentId.localeCompare(b.studentId);
}

function compareGroups<T extends { attempted: boolean; score: number; groupName: string; groupId: string }>(a: T, b: T) {
  if (a.attempted !== b.attempted) return a.attempted ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  const byName = a.groupName.localeCompare(b.groupName);
  if (byName !== 0) return byName;
  return a.groupId.localeCompare(b.groupId);
}

const submittedStatuses = ['submitted', 'auto_submitted'] as const;

const attemptInclude = {
  student: { include: { group: true, specialization: true } },
  responses: true,
} as const;

function attemptScore(status: string, score: number, responses: { isCorrect: boolean; marks: number }[]) {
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
      };
    })
    .filter((g) => g.attempted);
  totals.sort(compareGroups);
  return assignRanks(totals);
}

const OVERALL_TTL_MS = 30_000;
let overallIndividualCache: { at: number; rows: Awaited<ReturnType<typeof computeOverallIndividual>> } | null =
  null;

export function invalidateOverallIndividualCache() {
  overallIndividualCache = null;
}

async function computeOverallIndividual() {
  const [students, attempts, activityScores] = await Promise.all([
    prisma.student.findMany({
      where: { isActive: true, isGhost: false },
      include: { group: true, specialization: true },
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        status: { in: [...submittedStatuses] },
        quiz: { status: { in: ['published', 'closed'] } },
        student: { isGhost: false },
      },
      select: {
        studentId: true,
        score: true,
        quiz: { select: { countsForGroupLeaderboard: true } },
      },
    }),
    prisma.individualActivityScore.findMany({
      where: {
        activity: {
          type: { in: ['individual', 'both'] },
          countsForLeaderboard: true,
        },
        student: { isActive: true, isGhost: false },
      },
      select: { studentId: true, marks: true },
    }),
  ]);

  const quizByStudent = new Map<string, { score: number; groupScore: number; quizzesAttempted: number }>();
  for (const a of attempts) {
    const existing = quizByStudent.get(a.studentId);
    quizByStudent.set(a.studentId, {
      score: (existing?.score ?? 0) + a.score,
      groupScore: (existing?.groupScore ?? 0) + (a.quiz.countsForGroupLeaderboard ? a.score : 0),
      quizzesAttempted: (existing?.quizzesAttempted ?? 0) + 1,
    });
  }

  const activityByStudent = new Map<string, number>();
  for (const s of activityScores) {
    activityByStudent.set(s.studentId, (activityByStudent.get(s.studentId) ?? 0) + s.marks);
  }

  const rows = students.map((s) => {
    const quizAgg = quizByStudent.get(s.id);
    const quizPoints = quizAgg?.score ?? 0;
    const groupQuizPoints = quizAgg?.groupScore ?? 0;
    const activityPoints = activityByStudent.get(s.id) ?? 0;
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

export async function overallGroup() {
  const [individuals, groups, groupActivityScores] = await Promise.all([
    overallIndividual(),
    prisma.group.findMany({ where: { active: true } }),
    prisma.groupActivityScore.findMany({
      where: {
        activity: {
          type: { in: ['group', 'both'] },
          countsForLeaderboard: true,
        },
        group: { active: true },
      },
      select: { groupId: true, marks: true },
    }),
  ]);

  const activityByGroup = new Map<string, number>();
  for (const s of groupActivityScores) {
    activityByGroup.set(s.groupId, (activityByGroup.get(s.groupId) ?? 0) + s.marks);
  }

  const totals = groups.map((g) => {
    const members = individuals.filter((r) => r.groupId === g.id);
    // Quiz slice that counts toward group boards only.
    const quizPoints = members.reduce((sum, m) => sum + m.groupQuizPoints, 0);
    // Member contribution: group-counting quizzes + individual activity marks.
    const memberPoints = members.reduce((sum, m) => sum + m.groupQuizPoints + m.activityPoints, 0);
    // Group activity marks stay on the group only — not added to any student.
    const activityPoints = activityByGroup.get(g.id) ?? 0;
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
    };
  });
  totals.sort(compareGroups);
  return assignRanks(totals);
}

export type RankedRow = Ranked;
