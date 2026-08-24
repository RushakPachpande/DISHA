import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { AuthedRequest, requireAuth } from '../../middleware/auth.js';
import { isAdminPortalRole } from '../../lib/jwt.js';
import {
  ALL_QUIZZES_ID,
  dailyGroup,
  dailyGroupAll,
  dailyIndividual,
  dailyIndividualAll,
  isAllQuizzesQuery,
  latestDailyUpdate,
  latestDailyUpdateForQuizzes,
  overallBoardsToday,
  publishedQuizCount,
} from '../../lib/leaderboard.js';
import { resolveDailyQuizId } from '../../lib/resolve-quiz.js';
import { getSettings } from '../../lib/settings.js';

export const leaderboardsRouter = Router();

function canSee(isAdmin: boolean, visible: boolean) {
  return isAdmin || visible;
}

async function assertStudentPortalBoard(role: string | undefined, kind: 'individual' | 'group') {
  if (isAdminPortalRole(role)) return;
  const settings = await getSettings();
  if (!settings.studentLeaderboardEnabled) {
    throw new AppError(403, 'This leaderboard is not visible yet');
  }
  if (kind === 'group' && !settings.studentGroupLeaderboardEnabled) {
    throw new AppError(403, 'This leaderboard is not visible yet');
  }
}

function queryQuizId(req: AuthedRequest) {
  return typeof req.query.quizId === 'string' ? req.query.quizId : undefined;
}

leaderboardsRouter.get('/daily/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await assertStudentPortalBoard(req.auth?.role, 'individual');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } = await dailyIndividualAll();
      if (quizzes.length === 0) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
      if (!isAdmin && quizzes.every((quiz) => !quiz.dailyLeaderboardVisible)) {
        throw new AppError(403, 'This leaderboard is not visible yet');
      }
      const updated = await latestDailyUpdateForQuizzes(quizzes.map((quiz) => quiz.id));
      const updatedAt = updated?.toISOString() ?? null;
      return res.json({
        pending: false,
        quizId: ALL_QUIZZES_ID,
        quizName: 'All quizzes',
        quizCount: quizzes.length,
        updatedAt,
        releasedAt: updatedAt,
        rows,
      });
    }

    const quizId = await resolveDailyQuizId(rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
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
    await assertStudentPortalBoard(req.auth?.role, 'group');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } = await dailyGroupAll();
      if (quizzes.length === 0) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
      if (!isAdmin && quizzes.every((quiz) => !quiz.dailyGroupLeaderboardVisible)) {
        throw new AppError(403, 'This leaderboard is not visible yet');
      }
      const updated = await latestDailyUpdateForQuizzes(quizzes.map((quiz) => quiz.id));
      const updatedAt = updated?.toISOString() ?? null;
      return res.json({
        pending: false,
        quizId: ALL_QUIZZES_ID,
        quizName: 'All quizzes',
        quizCount: quizzes.length,
        updatedAt,
        releasedAt: updatedAt,
        rows,
      });
    }

    const quizId = await resolveDailyQuizId(rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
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
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [{ individuals: rows }, quizCount] = await Promise.all([
      overallBoardsToday(),
      publishedQuizCount(),
    ]);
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
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [{ groups: rows }, quizCount] = await Promise.all([overallBoardsToday(), publishedQuizCount()]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});
