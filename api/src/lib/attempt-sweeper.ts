import { prisma } from './prisma.js';
import { finalizeAttempt } from './attempt-lifecycle.js';
import { maybeReleaseLeaderboard } from './leaderboard.js';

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
    const quizIds = new Set<string>();
    for (const row of expired) {
      await finalizeAttempt(row.id, true);
      quizIds.add(row.quizId);
    }

    const pastCutoff = await prisma.quiz.findMany({
      where: {
        status: 'published',
        startCutoffAt: { lte: now },
        leaderboardReleasedAt: null,
      },
      select: { id: true },
    });
    for (const quiz of pastCutoff) {
      quizIds.add(quiz.id);
    }
    for (const quizId of quizIds) {
      await maybeReleaseLeaderboard(quizId);
    }
  } catch (err) {
    console.error('attempt sweeper failed', err);
  }
}
