import { PrismaClient } from '@prisma/client';
import { finalizeAttempt, rescoreAttempt } from '../src/lib/attempt-lifecycle.js';
import { dailyIndividual, dailyGroup } from '../src/lib/leaderboard.js';
import { LEADERBOARD_ATTEMPT_STATUSES } from '../src/lib/resolve-quiz.js';
import { resolveDailyQuizId } from '../src/lib/resolve-quiz.js';

const prisma = new PrismaClient();

async function main() {
  const now = new Date();
  console.log('=== Leaderboard reconcile ===');
  console.log('Time:', now.toISOString());

  const expired = await prisma.quizAttempt.findMany({
    where: { status: 'in_progress', deadlineAt: { lte: now } },
    select: { id: true, quizId: true, studentId: true },
  });
  console.log('Expired in_progress attempts:', expired.length);
  for (const row of expired) {
    await finalizeAttempt(row.id, true);
  }

  const finalized = await prisma.quizAttempt.findMany({
    where: {
      isAuthoritative: true,
      status: { in: ['submitted', 'auto_submitted'] },
    },
    select: { id: true },
  });
  console.log('Rescoring finalized attempts:', finalized.length);
  for (const row of finalized) {
    await rescoreAttempt(row.id);
  }

  const counts = await prisma.quizAttempt.groupBy({
    by: ['quizId', 'status', 'isAuthoritative'],
    _count: true,
  });
  console.log('Attempt counts by quiz/status/authoritative:', JSON.stringify(counts, null, 2));

  const quizId = await resolveDailyQuizId();
  if (quizId) {
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    const ind = await dailyIndividual(quizId);
    const grp = await dailyGroup(quizId);
    console.log('Resolved quiz:', quiz?.name, quizId);
    console.log('Daily individual rows:', ind.length);
    console.log('Daily group rows:', grp.length);
  } else {
    console.log('No quiz resolved for daily board');
  }

  const excluded = await prisma.quizAttempt.findMany({
    where: {
      OR: [
        { isAuthoritative: false },
        { status: { notIn: [...LEADERBOARD_ATTEMPT_STATUSES] } },
        { student: { isActive: false } },
      ],
    },
    include: { student: { select: { email: true, isActive: true } } },
    take: 20,
  });
  if (excluded.length > 0) {
    console.log('Sample excluded attempts (up to 20):');
    for (const a of excluded) {
      console.log(' -', a.student.email, a.status, 'auth=', a.isAuthoritative, 'active=', a.student.isActive);
    }
  }

  console.log('Done.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
