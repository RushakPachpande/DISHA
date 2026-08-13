import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { AuthedRequest, requireAuth } from '../../middleware/auth.js';
import {
  dailyGroup,
  dailyIndividual,
  leaderboardPending,
  maybeReleaseLeaderboard,
  overallGroup,
  overallIndividual,
  publishedQuizCount,
} from '../../lib/leaderboard.js';

export const leaderboardsRouter = Router();

async function resolveQuizId(quizId: string | undefined) {
  if (quizId) return quizId;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const today = await prisma.quiz.findFirst({
    where: { status: { in: ['published', 'closed'] }, scheduledDate: { gte: start, lt: end } },
    orderBy: { startsAt: 'desc' },
  });
  if (today) return today.id;
  const latest = await prisma.quiz.findFirst({
    where: { status: { in: ['published', 'closed'] } },
    orderBy: { scheduledDate: 'desc' },
  });
  return latest?.id ?? null;
}

function canSee(isAdmin: boolean, visible: boolean) {
  return isAdmin || visible;
}

leaderboardsRouter.get('/daily/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    await maybeReleaseLeaderboard(quizId);
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    const isAdmin = req.auth?.typ === 'admin';
    if (!canSee(isAdmin, quiz.dailyLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const pending = await leaderboardPending(quizId);
    const releasedAt = quiz.leaderboardReleasedAt?.toISOString() ?? null;
    if (pending.pending && !isAdmin) {
      return res.json({
        pending: true,
        reason: pending.reason,
        quizId,
        quizName: quiz.name,
        releasedAt,
        rows: [],
      });
    }
    const rows = await dailyIndividual(quizId);
    res.json({
      pending: pending.pending,
      reason: pending.reason,
      quizId,
      quizName: quiz.name,
      releasedAt,
      rows,
    });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/daily/group', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    await maybeReleaseLeaderboard(quizId);
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    const isAdmin = req.auth?.typ === 'admin';
    if (!canSee(isAdmin, quiz.dailyGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const pending = await leaderboardPending(quizId);
    const releasedAt = quiz.leaderboardReleasedAt?.toISOString() ?? null;
    if (pending.pending && !isAdmin) {
      return res.json({
        pending: true,
        reason: pending.reason,
        quizId,
        quizName: quiz.name,
        releasedAt,
        rows: [],
      });
    }
    const rows = await dailyGroup(quizId);
    res.json({
      pending: pending.pending,
      reason: pending.reason,
      quizId,
      quizName: quiz.name,
      releasedAt,
      rows,
    });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/overall/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    const quiz = quizId ? await prisma.quiz.findUnique({ where: { id: quizId } }) : null;
    const isAdmin = req.auth?.typ === 'admin';
    if (quiz && !canSee(isAdmin, quiz.overallLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [rows, quizCount] = await Promise.all([overallIndividual(), publishedQuizCount()]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/overall/group', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    const quiz = quizId ? await prisma.quiz.findUnique({ where: { id: quizId } }) : null;
    const isAdmin = req.auth?.typ === 'admin';
    if (quiz && !canSee(isAdmin, quiz.overallGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [rows, quizCount] = await Promise.all([overallGroup(), publishedQuizCount()]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});
