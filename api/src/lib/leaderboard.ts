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
      student: { isActive: true },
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
  const individuals = await dailyIndividual(quizId);
  const groups = await prisma.group.findMany({
    where: { active: true },
    include: { _count: { select: { students: { where: { isActive: true } } } } },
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

export async function overallIndividual() {
  const [students, attempts] = await Promise.all([
    prisma.student.findMany({
      where: { isActive: true },
      include: { group: true, specialization: true },
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        status: { in: [...submittedStatuses] },
        quiz: { status: { in: ['published', 'closed'] } },
      },
    }),
  ]);

  const byStudent = new Map<string, { score: number; quizzesAttempted: number }>();
  for (const a of attempts) {
    const existing = byStudent.get(a.studentId);
    byStudent.set(a.studentId, {
      score: (existing?.score ?? 0) + a.score,
      quizzesAttempted: (existing?.quizzesAttempted ?? 0) + 1,
    });
  }

  const rows = students.map((s) => {
    const agg = byStudent.get(s.id);
    return {
      studentId: s.id,
      fullName: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      specializationId: s.specializationId,
      specializationName: s.specialization?.name ?? null,
      score: agg?.score ?? 0,
      attempted: Boolean(agg),
      quizzesAttempted: agg?.quizzesAttempted ?? 0,
    };
  });
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

export async function overallGroup() {
  const individuals = await overallIndividual();
  const groups = await prisma.group.findMany({ where: { active: true } });
  const totals = groups.map((g) => {
    const members = individuals.filter((r) => r.groupId === g.id);
    const attemptedCount = members.filter((m) => m.attempted).length;
    return {
      groupId: g.id,
      groupName: g.name,
      memberCount: members.length,
      attemptedCount,
      attempted: attemptedCount > 0,
      score: members.reduce((sum, m) => sum + m.score, 0),
    };
  });
  totals.sort(compareGroups);
  return assignRanks(totals);
}

export type RankedRow = Ranked;
