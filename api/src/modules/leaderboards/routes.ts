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
  resolveAdminProgramFilter,
  resolveStudentProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';

export const leaderboardsRouter = Router();

function canSee(isAdmin: boolean, visible: boolean) {
  return isAdmin || visible;
}

async function boardCourseIds(req: AuthedRequest): Promise<string[]> {
  const role = req.auth?.role;
  if (isAdminPortalRole(role)) {
    const filter = await resolveAdminProgramFilter(req);
    if (filter.courseIds.length > 0) return filter.courseIds;
    throw new AppError(400, 'collegeId and courseId are required', 'PROGRAM_SCOPE_REQUIRED');
  }
  if (role === 'mentor') {
    const actor = await loadPortalActor(req);
    const group = actor.groupId
      ? await prisma.group.findUnique({ where: { id: actor.groupId }, select: { courseId: true } })
      : null;
    if (!group?.courseId) throw new AppError(400, 'Mentor group program is not configured');
    return [group.courseId];
  }
  return [(await resolveStudentProgramScope(req.auth!.sub)).courseId];
}

async function boardCourseId(req: AuthedRequest): Promise<string> {
  const ids = await boardCourseIds(req);
  const first = ids[0];
  if (!first) throw new AppError(400, 'collegeId and courseId are required', 'PROGRAM_SCOPE_REQUIRED');
  return first;
}

function rerankByScore<T extends { score: number; rank?: number }>(rows: T[]): T[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

async function dailyIndividualAcrossCourses(courseIds: string[]) {
  const parts = await Promise.all(courseIds.map((courseId) => dailyIndividualAll(courseId)));
  const quizzes = parts.flatMap((part) => part.quizzes);
  const rows = rerankByScore(parts.flatMap((part) => part.rows));
  return { quizzes, rows };
}

async function dailyGroupAcrossCourses(courseIds: string[]) {
  const parts = await Promise.all(courseIds.map((courseId) => dailyGroupAll(courseId)));
  const quizzes = parts.flatMap((part) => part.quizzes);
  const rows = rerankByScore(parts.flatMap((part) => part.rows));
  return { quizzes, rows };
}

async function overallAcrossCourses(courseIds: string[]) {
  const parts = await Promise.all(courseIds.map((courseId) => overallBoardsToday(courseId)));
  const quizCounts = await Promise.all(courseIds.map((courseId) => publishedQuizCount(courseId)));
  return {
    individuals: rerankByScore(parts.flatMap((part) => part.individuals)),
    groups: rerankByScore(parts.flatMap((part) => part.groups)),
    quizCount: quizCounts.reduce((sum, n) => sum + n, 0),
  };
}

async function assertStudentPortalBoard(
  req: AuthedRequest,
  kind: 'individual' | 'group',
  period: 'daily' | 'overall',
) {
  if (isAdminPortalRole(req.auth?.role)) return;
  const courseId = await boardCourseId(req);
  const settings = await getSettings(courseId);
  if (!settings.studentLeaderboardEnabled) {
    throw new AppError(403, 'This leaderboard is not visible yet');
  }
  if (kind === 'individual') {
    if (!settings.studentIndividualLeaderboardEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (period === 'daily' && !settings.studentIndividualTodayEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (period === 'overall' && !settings.studentIndividualOverallEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
  }
  if (kind === 'group') {
    if (!settings.studentGroupLeaderboardEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (period === 'daily' && !settings.studentGroupTodayEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (period === 'overall' && !settings.studentGroupOverallEnabled) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
  }
}

function queryQuizId(req: AuthedRequest) {
  return typeof req.query.quizId === 'string' ? req.query.quizId : undefined;
}

const adminScope = [requireAuth, requireProgramScope()] as const;

leaderboardsRouter.get('/daily/individual', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await assertStudentPortalBoard(req, 'individual', 'daily');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);
    const courseIds = await boardCourseIds(req);
    const courseId = courseIds[0]!;

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } =
        courseIds.length > 1
          ? await dailyIndividualAcrossCourses(courseIds)
          : await dailyIndividualAll(courseId);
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

    const quizId = rawQuizId && !isAllQuizzesQuery(rawQuizId)
      ? rawQuizId
      : await resolveDailyQuizId(courseId, rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findFirst({
      where: { id: quizId, courseId: { in: courseIds } },
    });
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
    await assertStudentPortalBoard(req, 'group', 'daily');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    const rawQuizId = queryQuizId(req);
    const courseIds = await boardCourseIds(req);
    const courseId = courseIds[0]!;

    if (isAllQuizzesQuery(rawQuizId)) {
      const { quizzes, rows } =
        courseIds.length > 1 ? await dailyGroupAcrossCourses(courseIds) : await dailyGroupAll(courseId);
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

    const quizId = rawQuizId && !isAllQuizzesQuery(rawQuizId)
      ? rawQuizId
      : await resolveDailyQuizId(courseId, rawQuizId);
    if (!quizId) return res.json({ pending: true, reason: 'no_quiz', rows: [] });
    const quiz = await prisma.quiz.findFirst({
      where: { id: quizId, courseId: { in: courseIds } },
    });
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
    const courseIds = await boardCourseIds(req);
    const courseId = courseIds[0]!;
    const quizId = await resolveDailyQuizId(
      courseId,
      typeof req.query.quizId === 'string' ? req.query.quizId : undefined,
    );
    const quiz = quizId
      ? await prisma.quiz.findFirst({ where: { id: quizId, courseId: { in: courseIds } } })
      : null;
    await assertStudentPortalBoard(req, 'individual', 'overall');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (courseIds.length > 1) {
      const { individuals: rows, quizCount } = await overallAcrossCourses(courseIds);
      return res.json({ pending: false, quizCount, rows });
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
    const courseIds = await boardCourseIds(req);
    const courseId = courseIds[0]!;
    const quizId = await resolveDailyQuizId(
      courseId,
      typeof req.query.quizId === 'string' ? req.query.quizId : undefined,
    );
    const quiz = quizId
      ? await prisma.quiz.findFirst({ where: { id: quizId, courseId: { in: courseIds } } })
      : null;
    await assertStudentPortalBoard(req, 'group', 'overall');
    const isAdmin = isAdminPortalRole(req.auth?.role);
    if (quiz && !canSee(isAdmin, quiz.overallGroupLeaderboardVisible)) {
      throw new AppError(403, 'This leaderboard is not visible yet');
    }
    if (courseIds.length > 1) {
      const { groups: rows, quizCount } = await overallAcrossCourses(courseIds);
      return res.json({ pending: false, quizCount, rows });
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
