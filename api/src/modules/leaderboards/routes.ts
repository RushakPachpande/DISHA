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
import { loadPortalActor } from '../../lib/portal-actor.js';
import {
  requireProgramScope,
  resolveProgramScopePair,
  resolveStudentProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';

export const leaderboardsRouter = Router();

function canSee(isAdmin: boolean, visible: boolean) {
  return isAdmin || visible;
}

async function boardCourseId(req: AuthedRequest): Promise<string> {
  const role = req.auth?.role;
  if (isAdminPortalRole(role)) {
    const scoped = (req as ScopedRequest).programScope;
    if (scoped) return scoped.courseId;
    const collegeId = typeof req.query.collegeId === 'string' ? req.query.collegeId : undefined;
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId : undefined;
    if (!collegeId || !courseId) {
      throw new AppError(400, 'collegeId and courseId are required', 'PROGRAM_SCOPE_REQUIRED');
    }
    return (await resolveProgramScopePair(collegeId, courseId)).courseId;
  }
  if (role === 'mentor') {
    const actor = await loadPortalActor(req);
    const group = actor.groupId
      ? await prisma.group.findUnique({ where: { id: actor.groupId }, select: { courseId: true } })
      : null;
    if (!group?.courseId) throw new AppError(400, 'Mentor group program is not configured');
    return group.courseId;
  }
  return (await resolveStudentProgramScope(req.auth!.sub)).courseId;
}

async function assertStudentPortalBoard(
  req: AuthedRequest,
  kind: 'individual' | 'group',
) {
  if (isAdminPortalRole(req.auth?.role)) return;
  const courseId = await boardCourseId(req);
  const settings = await getSettings(courseId);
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

const adminScope = [requireAuth, requireProgramScope()] as const;

leaderboardsRouter.get('/daily/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await assertStudentPortalBoard(req, 'individual');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);
    const courseId = await boardCourseId(req);

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } = await dailyIndividualAll(courseId);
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

    const quizId = await resolveDailyQuizId(courseId, rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findFirst({ where: { id: quizId, courseId } });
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
    await assertStudentPortalBoard(req, 'group');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);
    const courseId = await boardCourseId(req);

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } = await dailyGroupAll(courseId);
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

    const quizId = await resolveDailyQuizId(courseId, rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findFirst({ where: { id: quizId, courseId } });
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
    const courseId = await boardCourseId(req);
    const quizId = await resolveDailyQuizId(
      courseId,
      typeof req.query.quizId === 'string' ? req.query.quizId : undefined,
    );
    const quiz = quizId ? await prisma.quiz.findFirst({ where: { id: quizId, courseId } }) : null;
    await assertStudentPortalBoard(req, 'individual');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [{ individuals: rows }, quizCount] = await Promise.all([
      overallBoardsToday(courseId),
      publishedQuizCount(courseId),
    ]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});

leaderboardsRouter.get('/overall/group', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const courseId = await boardCourseId(req);
    const quizId = await resolveDailyQuizId(
      courseId,
      typeof req.query.quizId === 'string' ? req.query.quizId : undefined,
    );
    const quiz = quizId ? await prisma.quiz.findFirst({ where: { id: quizId, courseId } }) : null;
    await assertStudentPortalBoard(req, 'group');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    const [{ groups: rows }, quizCount] = await Promise.all([
      overallBoardsToday(courseId),
      publishedQuizCount(courseId),
    ]);
    res.json({ pending: false, quizCount, rows });
  } catch (err) {
    next(err);
  }
});

// Admin export endpoints with explicit scope
leaderboardsRouter.get('/admin/overview', ...adminScope, async (req: ScopedRequest, res, next) => {
  try {
    const scope = scopeQuery(req);
    const [{ individuals }, quizCount] = await Promise.all([
      overallBoardsToday(scope.courseId),
      publishedQuizCount(scope.courseId),
    ]);
    res.json({ quizCount, individuals });
  } catch (err) {
    next(err);
  }
});
