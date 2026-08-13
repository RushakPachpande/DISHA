import { prisma } from './prisma.js';

export async function maybeReleaseLeaderboard(quizId: string) {
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
  if (!quiz || quiz.status !== 'published') return quiz;
  const now = new Date();
  if (quiz.startCutoffAt > now) return quiz;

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
  if (quiz.startCutoffAt > new Date()) return { pending: true, reason: 'before_cutoff' as const };
  const active = await prisma.quizAttempt.count({
    where: { quizId, isAuthoritative: true, status: 'in_progress' },
  });
  if (active > 0) return { pending: true, reason: 'active_attempts' as const, active };
  return { pending: false as const, reason: 'released' as const };
}

type Ranked = { rank: number; score: number; [k: string]: unknown };

export function assignRanks<T extends { score: number }>(rows: T[]): (T & { rank: number })[] {
  let lastScore: number | null = null;
  let lastRank = 0;
  return rows.map((row, i) => {
    if (lastScore === null || row.score !== lastScore) {
      lastRank = i + 1;
      lastScore = row.score;
    }
    return { ...row, rank: lastRank };
  });
}

export async function dailyIndividual(quizId: string) {
  const attempts = await prisma.quizAttempt.findMany({
    where: {
      quizId,
      isAuthoritative: true,
      status: { in: ['submitted', 'auto_submitted'] },
    },
    include: {
      student: { include: { group: true } },
    },
  });
  const rows = attempts
    .map((a) => ({
      studentId: a.studentId,
      fullName: a.student.fullName ?? a.student.email,
      groupId: a.student.groupId,
      groupName: a.student.group?.name ?? null,
      score: a.score,
      status: a.status,
    }))
    .sort((a, b) => b.score - a.score);
  return assignRanks(rows);
}

export async function dailyGroup(quizId: string) {
  const individuals = await dailyIndividual(quizId);
  const groups = await prisma.group.findMany({ where: { active: true } });
  const totals = groups.map((g) => {
    const members = individuals.filter((r) => r.groupId === g.id);
    return {
      groupId: g.id,
      groupName: g.name,
      memberCount: members.length,
      score: members.reduce((sum, m) => sum + m.score, 0),
    };
  });
  totals.sort((a, b) => b.score - a.score);
  return assignRanks(totals);
}

export async function overallIndividual() {
  const attempts = await prisma.quizAttempt.findMany({
    where: {
      isAuthoritative: true,
      status: { in: ['submitted', 'auto_submitted'] },
      quiz: { status: { in: ['published', 'closed'] } },
    },
    include: { student: { include: { group: true } }, quiz: true },
  });
  const byStudent = new Map<
    string,
    { studentId: string; fullName: string; groupId: string | null; groupName: string | null; score: number }
  >();
  for (const a of attempts) {
    const existing = byStudent.get(a.studentId);
    const next = (existing?.score ?? 0) + a.score;
    byStudent.set(a.studentId, {
      studentId: a.studentId,
      fullName: a.student.fullName ?? a.student.email,
      groupId: a.student.groupId,
      groupName: a.student.group?.name ?? null,
      score: next,
    });
  }
  const rows = [...byStudent.values()].sort((a, b) => b.score - a.score);
  return assignRanks(rows);
}

export async function overallGroup() {
  const individuals = await overallIndividual();
  const groups = await prisma.group.findMany({ where: { active: true } });
  const totals = groups.map((g) => {
    const members = individuals.filter((r) => r.groupId === g.id);
    return {
      groupId: g.id,
      groupName: g.name,
      memberCount: members.length,
      score: members.reduce((sum, m) => sum + m.score, 0),
    };
  });
  totals.sort((a, b) => b.score - a.score);
  return assignRanks(totals);
}

export type RankedRow = Ranked;
