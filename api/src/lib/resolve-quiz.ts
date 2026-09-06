import { prisma } from './prisma.js';
import { istDayBounds } from './ist-date.js';

export const LEADERBOARD_ATTEMPT_STATUSES = ['in_progress', 'submitted', 'auto_submitted'] as const;

const publishedStatuses = ['published', 'closed'] as const;

export function boardAttemptWhere() {
  return {
    isAuthoritative: true,
    disqualified: false,
    status: {
      in: [...LEADERBOARD_ATTEMPT_STATUSES] as ('in_progress' | 'submitted' | 'auto_submitted')[],
    },
  };
}

/** Authoritative attempts that still count toward scores / boards. */
export function scoringAttemptWhere() {
  return { isAuthoritative: true as const, disqualified: false as const };
}

export async function resolveDailyQuizId(courseId: string, explicitQuizId?: string) {
  if (explicitQuizId) return explicitQuizId;

  const { start, end } = istDayBounds();

  const todayQuizzes = await prisma.quiz.findMany({
    where: {
      courseId,
      status: { in: [...publishedStatuses] },
      scheduledDate: { gte: start, lt: end },
    },
    orderBy: { startsAt: 'desc' },
    include: {
      attempts: {
        where: boardAttemptWhere(),
        orderBy: { updatedAt: 'desc' },
        take: 1,
      },
    },
  });

  const todayWithAttempts = todayQuizzes.filter((q) => q.attempts.length > 0);
  if (todayWithAttempts.length > 0) {
    todayWithAttempts.sort((a, b) => {
      const countDiff = b.attempts.length - a.attempts.length;
      if (countDiff !== 0) return countDiff;
      return b.attempts[0]!.updatedAt.getTime() - a.attempts[0]!.updatedAt.getTime();
    });
    return todayWithAttempts[0]!.id;
  }

  const latestWithAttempts = await prisma.quiz.findFirst({
    where: {
      courseId,
      status: { in: [...publishedStatuses] },
      attempts: { some: boardAttemptWhere() },
    },
    orderBy: { scheduledDate: 'desc' },
  });
  if (latestWithAttempts) return latestWithAttempts.id;

  const latest = await prisma.quiz.findFirst({
    where: { courseId, status: { in: [...publishedStatuses] } },
    orderBy: { scheduledDate: 'desc' },
  });
  return latest?.id ?? null;
}

export async function resolveStudentTodayQuizId(courseId: string) {
  const { start, end } = istDayBounds();
  const quiz = await prisma.quiz.findFirst({
    where: {
      courseId,
      status: 'published',
      scheduledDate: { gte: start, lt: end },
    },
    orderBy: { startsAt: 'desc' },
  });
  return quiz?.id ?? null;
}
