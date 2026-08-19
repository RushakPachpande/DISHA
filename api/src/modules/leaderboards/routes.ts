import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { AuthedRequest, requireAuth } from '../../middleware/auth.js';
import {
  dailyGroup,
  dailyIndividual,
  latestDailyUpdate,
  overallGroup,
  overallIndividual,
  publishedQuizCount,
} from '../../lib/leaderboard.js';
import { resolveDailyQuizId } from '../../lib/resolve-quiz.js';
import { getSettings } from '../../lib/settings.js';

export const leaderboardsRouter = Router();

function canSee(isAdmin: boolean, visible: boolean) {
  return isAdmin || visible;
}

function isStaff(role: string | undefined) {
  return role === 'admin' || role === 'mentor';
}

async function assertStudentPortalBoard(role: string | undefined, kind: 'individual' | 'group') {
  if (isStaff(role)) return;
  const settings = await getSettings();
  if (!settings.studentLeaderboardEnabled) {
    throw new AppError(403, 'This leaderboard is not visible yet');
  }
  if (kind === 'group' && !settings.studentGroupLeaderboardEnabled) {
    throw new AppError(403, 'This leaderboard is not visible yet');
  }
}

leaderboardsRouter.get('/daily/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveDailyQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    await assertStudentPortalBoard(req.auth?.role, 'individual');
    const isAdmin = req.auth?.role === 'admin';
    if (!canSee(isAdmin, quiz.dailyLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [rows, updated] = await Promise.all([dailyIndividual(quizId), latestDailyUpdate(quizId)]);
    const updatedAt = updated?.toISOString() ?? null;
    res.json({
      pending: false,
      quizId,
      quizName: quiz.name,
      updatedAt,
      releasedAt: updatedAt,
      rows,
    });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/daily/group', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveDailyQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    await assertStudentPortalBoard(req.auth?.role, 'group');
    const isAdmin = req.auth?.role === 'admin';
    if (!canSee(isAdmin, quiz.dailyGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [rows, updated] = await Promise.all([dailyGroup(quizId), latestDailyUpdate(quizId)]);
    const updatedAt = updated?.toISOString() ?? null;
    res.json({
      pending: false,
      quizId,
      quizName: quiz.name,
      updatedAt,
      releasedAt: updatedAt,
      rows,
    });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/overall/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quizId = await resolveDailyQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    const quiz = quizId ? await prisma.quiz.findUnique({ where: { id: quizId } }) : null;
    await assertStudentPortalBoard(req.auth?.role, 'individual');
    const isAdmin = req.auth?.role === 'admin';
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
    const quizId = await resolveDailyQuizId(typeof req.query.quizId === 'string' ? req.query.quizId : undefined);
    const quiz = quizId ? await prisma.quiz.findUnique({ where: { id: quizId } }) : null;
    await assertStudentPortalBoard(req.auth?.role, 'group');
    const isAdmin = req.auth?.role === 'admin';
    if (quiz && !canSee(isAdmin, quiz.overallGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [rows, quizCount] = await Promise.all([overallGroup(), publishedQuizCount()]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});
