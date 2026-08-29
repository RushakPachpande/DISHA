import { prisma } from './prisma.js';
import { finalizeAttempt } from './attempt-lifecycle.js';
import { finalizeAssessmentAttempt } from './assessment-lifecycle.js';
import { invalidateOverallIndividualCache } from './leaderboard.js';

const INTERVAL_MS = 15_000;

export function startAttemptSweeper() {
  const timer = setInterval(() => {
    void tick();
  }, INTERVAL_MS);
  timer.unref();
}

async function tick() {
  const now = new Date();
  try {
    const expired = await prisma.quizAttempt.findMany({
      where: {
        status: 'in_progress',
        deadlineAt: { lte: now },
      },
      select: { id: true, quizId: true },
      take: 100,
    });
    for (const row of expired) {
      await finalizeAttempt(row.id, true);
    }
    if (expired.length > 0) invalidateOverallIndividualCache();

    const expiredAssessments = await prisma.assessmentAttempt.findMany({
      where: {
        status: 'in_progress',
        deadlineAt: { lte: now },
      },
      select: { id: true },
      take: 100,
    });
    for (const row of expiredAssessments) {
      await finalizeAssessmentAttempt(row.id, true);
    }
  } catch (err) {
    console.error('attempt sweeper failed', err);
  }
}
