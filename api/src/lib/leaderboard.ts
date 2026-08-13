import { prisma } from './prisma.js';

export async function maybeReleaseLeaderboard(quizId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz || quiz.status !== 'published') return quiz;
  const now = new Date();
  if (quiz.endsAt > now) return quiz;

  const active = await prisma.quizAttempt.count({
    where: {
      quizId,
      isAuthoritative: true,
      status: 'in_progress',
    },
  });
  if (active > 0) return quiz;
  if (quiz.leaderboardReleasedAt) return quiz;

  return prisma.quiz.update({
    where: { id: quizId },
    data: { leaderboardReleasedAt: now },
  });
}

export async function leaderboardPending(quizId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz) return { pending: true, reason: 'not_found' as const };
  if (quiz.endsAt > new Date()) return { pending: true, reason: 'before_end' as const };
  const active = await prisma.quizAttempt.count({
    where: { quizId, isAuthoritative: true, status: 'in_progress' },
  });
  if (active > 0) return { pending: true, reason: 'active_attempts' as const, active };
  return { pending: false as const, reason: 'released' as const };
}

type Ranked = { rank: number; score: number; [k: string]: unknown };

/** DENSE_RANK on score: ties share a rank; next distinct score is +1 (no gaps). */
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

const studentInclude = { group: true, specialization: true } as const;

export async function publishedQuizCount() {
  return prisma.quiz.count({ where: { status: { in: ['published', 'closed'] } } });
}

export async function dailyIndividual(quizId: string) {
  const [students, attempts] = await Promise.all([
    prisma.student.findMany({
      where: { isActive: true },
      include: studentInclude,
    }),
    prisma.quizAttempt.findMany({
      where: {
        quizId,
        isAuthoritative: true,
        status: { in: ['submitted', 'auto_submitted'] },
      },
    }),
  ]);

  const byStudent = new Map(attempts.map((a) => [a.studentId, a]));
  const rows = students.map((s) => {
    const attempt = byStudent.get(s.id);
    return {
      studentId: s.id,
      fullName: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      specializationId: s.specializationId,
      specializationName: s.specialization?.name ?? null,
      score: attempt?.score ?? 0,
      attempted: Boolean(attempt),
      ...(attempt ? { maxScore: attempt.maxScore, status: attempt.status } : {}),
    };
  });
  rows.sort(compareIndividuals);
  return assignRanks(rows);
}

export async function dailyGroup(quizId: string) {
  const individuals = await dailyIndividual(quizId);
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

export async function overallIndividual() {
  const [students, attempts] = await Promise.all([
    prisma.student.findMany({
      where: { isActive: true },
      include: studentInclude,
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        status: { in: ['submitted', 'auto_submitted'] },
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
