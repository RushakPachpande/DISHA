import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import {
  buildAttemptOrders,
  expireIfNeeded,
  finalizeAttempt,
  saveResponse,
} from '../../lib/attempt-lifecycle.js';
import { assertTodayAttendanceMarked } from '../../lib/attendance.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import { istDisplayDateTime } from '../../lib/ist-date.js';
import {
  assertCourseResource,
  assertStudentInScope,
  contentWhere,
  requireProgramScope,
  resolveStudentProgramScope,
  scopeQuery,
  studentWhere,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { scheduleDailyScoreRefresh } from '../../lib/daily-score-engine.js';
import { emitInvalidate } from '../../socket/emitter.js';

const responseSchema = z.object({
  selectedOptionIds: z.array(z.string().uuid()),
});

const reattemptSchema = z.object({
  studentId: z.string().uuid(),
  quizId: z.string().uuid(),
  note: z.string().max(500).optional(),
});

export const attemptsRouter = Router();

function serializeReattemptGrant(g: {
  id: string;
  note: string | null;
  grantedAt: Date;
  consumedAt: Date | null;
  student: {
    id: string;
    fullName: string | null;
    email: string;
    isGhost: boolean;
    group: { name: string } | null;
  };
  quiz: { id: string; name: string };
}) {
  return {
    id: g.id,
    note: g.note,
    grantedAt: g.grantedAt.toISOString(),
    consumedAt: g.consumedAt ? g.consumedAt.toISOString() : null,
    student: {
      id: g.student.id,
      fullName: g.student.fullName,
      email: g.student.email,
      isGhost: g.student.isGhost,
      groupName: g.student.group?.name ?? null,
    },
    quiz: { id: g.quiz.id, name: g.quiz.name },
  };
}

attemptsRouter.get(
  '/reattempts',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const grants = await prisma.reattemptGrant.findMany({
        where: { quiz: contentWhere(scope), student: studentWhere(scope) },
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              isGhost: true,
              group: { select: { name: true } },
            },
          },
          quiz: { select: { id: true, name: true } },
        },
        orderBy: { grantedAt: 'desc' },
      });
      res.json({ grants: grants.map(serializeReattemptGrant) });
    } catch (err) {
      next(err);
    }
  },
);

attemptsRouter.post(
  '/start/:quizId',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const scope = await resolveStudentProgramScope(req.auth!.sub);
      const quiz = await prisma.quiz.findFirst({
        where: { id: req.params.quizId, ...contentWhere(scope) },
      });
      if (!quiz || quiz.status === 'draft') throw new AppError(404, 'Quiz not found');
      const now = new Date();
      if (now < quiz.startsAt) {
        throw new AppError(
          400,
          `Today's quiz will start at ${istDisplayDateTime(quiz.startsAt)}`,
          'NOT_STARTED',
        );
      }

      const inProgress = await prisma.quizAttempt.findFirst({
        where: { studentId: req.auth!.sub, quizId: quiz.id, status: 'in_progress' },
      });
      if (inProgress) {
        const current = await expireIfNeeded(inProgress.id);
        if (current && current.status === 'in_progress') {
          return res.json({ attempt: await presentAttempt(current.id, false) });
        }
      }

      const grant = await prisma.reattemptGrant.findFirst({
        where: { studentId: req.auth!.sub, quizId: quiz.id, consumedAt: null },
        orderBy: { grantedAt: 'desc' },
      });

      if (quiz.status === 'closed' && !grant) {
        throw new AppError(404, 'Quiz not found');
      }
      if (quiz.status !== 'published' && quiz.status !== 'closed') {
        throw new AppError(404, 'Quiz not found');
      }

      const prior = await prisma.quizAttempt.findFirst({
        where: { studentId: req.auth!.sub, quizId: quiz.id, isAuthoritative: true },
        orderBy: { createdAt: 'desc' },
      });

      if (prior && (prior.status === 'submitted' || prior.status === 'auto_submitted') && !grant) {
        throw new AppError(409, 'You have already completed this quiz', 'ALREADY_ATTEMPTED');
      }

      if (!grant && now > quiz.endsAt) {
        throw new AppError(400, "Today's quiz has ended.", 'ENDED');
      }

      if (quiz.requireAttendance) {
        await assertTodayAttendanceMarked(req.auth!.sub);
      }

      const orders = await buildAttemptOrders(quiz.id, quiz.questionShuffle, quiz.optionShuffle);
      const startedAt = new Date();
      const attempt = await prisma.$transaction(async (tx) => {
        if (grant) {
          // Ensure a clean slate if anything remained from before the grant wipe.
          await tx.quizAttempt.deleteMany({
            where: { studentId: req.auth!.sub, quizId: quiz.id },
          });
          await tx.reattemptGrant.update({
            where: { id: grant.id },
            data: { consumedAt: startedAt },
          });
        }
        return tx.quizAttempt.create({
          data: {
            studentId: req.auth!.sub,
            quizId: quiz.id,
            startedAt,
            deadlineAt: new Date(startedAt.getTime() + quiz.durationSeconds * 1000),
            status: 'in_progress',
            isAuthoritative: true,
            reattemptOf: null,
            questionOrder: orders.questionOrder,
            optionOrders: orders.optionOrders,
            maxScore: orders.maxScore,
          },
        });
      });

      res.status(201).json({ attempt: await presentAttempt(attempt.id, false) });
    } catch (err) {
      next(err);
    }
  },
);

attemptsRouter.get('/:id', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const scope = await resolveStudentProgramScope(req.auth!.sub);
    const attempt = await prisma.quizAttempt.findFirst({
      where: {
        id: req.params.id,
        studentId: req.auth!.sub,
        quiz: contentWhere(scope),
      },
    });
    if (!attempt) throw new AppError(404, 'Attempt not found');
    const current = await expireIfNeeded(attempt.id);
    if (!current) throw new AppError(404, 'Attempt not found');
    const quiz = await prisma.quiz.findUnique({ where: { id: current.quizId } });
    const reveal = current.status !== 'in_progress';
    res.json({
      attempt: await presentAttempt(
        current.id,
        Boolean(reveal && quiz?.answersVisible),
        quiz?.scoreVisible ?? false,
      ),
    });
  } catch (err) {
    next(err);
  }
});

attemptsRouter.put(
  '/:id/responses/:questionId',
  requireAuth,
  requireStudent,
  validateBody(responseSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const scope = await resolveStudentProgramScope(req.auth!.sub);
      const attempt = await prisma.quizAttempt.findFirst({
        where: {
          id: req.params.id,
          studentId: req.auth!.sub,
          quiz: contentWhere(scope),
        },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');
      const { selectedOptionIds } = req.body as z.infer<typeof responseSchema>;
      const response = await saveResponse(attempt.id, req.params.questionId, selectedOptionIds);
      res.json({
        response: {
          questionId: response.questionId,
          selectedOptionIds: response.selectedOptionIds,
          answeredAt: response.answeredAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

attemptsRouter.post(
  '/:id/submit',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const scope = await resolveStudentProgramScope(req.auth!.sub);
      const attempt = await prisma.quizAttempt.findFirst({
        where: {
          id: req.params.id,
          studentId: req.auth!.sub,
          quiz: contentWhere(scope),
        },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');
      const current = await expireIfNeeded(attempt.id);
      if (!current) throw new AppError(404, 'Attempt not found');
      if (current.status === 'in_progress') {
        const quiz = await prisma.quiz.findUnique({ where: { id: attempt.quizId } });
        await finalizeAttempt(current.id, false);
        invalidateOverallIndividualCache(quiz?.courseId ?? undefined);
      }
      const quiz = await prisma.quiz.findUnique({ where: { id: attempt.quizId } });
      const updated = await prisma.quizAttempt.findUnique({ where: { id: attempt.id } });
      res.json({
        attempt: {
          id: updated!.id,
          status: updated!.status,
          submittedAt: updated!.submittedAt,
          score: quiz?.scoreVisible ? updated!.score : null,
          maxScore: updated!.maxScore,
          deadlineAt: updated!.deadlineAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

attemptsRouter.post(
  '/reattempt',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(reattemptSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const { studentId, quizId, note } = req.body as z.infer<typeof reattemptSchema>;
      const quiz = await prisma.quiz.findFirst({ where: { id: quizId, ...contentWhere(scope) } });
      await assertCourseResource(scope, quiz);
      await assertStudentInScope(scope, studentId);
      const attempts = await prisma.quizAttempt.findMany({
        where: { studentId, quizId },
        orderBy: { createdAt: 'desc' },
      });
      if (attempts.length === 0) {
        throw new AppError(404, 'No attempt found for this student and quiz');
      }
      if (attempts.some((a) => a.status === 'in_progress')) {
        throw new AppError(409, 'Student still has an active attempt');
      }
      const existing = await prisma.reattemptGrant.findFirst({
        where: { studentId, quizId, consumedAt: null },
      });
      if (existing) {
        throw new AppError(
          409,
          'An unused re-attempt grant already exists for this student and quiz',
        );
      }

      // Wipe attempts (+ cascaded responses) so score/leaderboards treat them as never attempted.
      const grant = await prisma.$transaction(async (tx) => {
        await tx.quizAttempt.deleteMany({ where: { studentId, quizId } });
        return tx.reattemptGrant.create({
          data: { studentId, quizId, note: note ?? null },
        });
      });
      invalidateOverallIndividualCache(scope.courseId);
      if (quiz?.scheduledDate) scheduleDailyScoreRefresh(quiz.scheduledDate, scope.courseId);
      emitInvalidate(
        { courseId: scope.courseId, userId: studentId },
        {
          tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
          courseId: scope.courseId,
          ids: [quizId, studentId],
        },
      );
      res.json({ grant });
    } catch (err) {
      next(err);
    }
  },
);

async function presentAttempt(attemptId: string, includeAnswers: boolean, includeScore = false) {
  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: true,
      responses: true,
    },
  });
  if (!attempt) throw new AppError(404, 'Attempt not found');
  const questions = await prisma.question.findMany({
    where: { id: { in: attempt.questionOrder }, quizId: attempt.quizId },
    include: { options: true },
  });
  const byId = new Map(questions.map((q) => [q.id, q]));
  const optionOrders = (attempt.optionOrders ?? {}) as Record<string, string[]>;
  const orderedQuestions = attempt.questionOrder
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((q) => {
      const order = optionOrders[q!.id] ?? q!.options.map((o) => o.id);
      const options = order
        .map((oid) => q!.options.find((o) => o.id === oid))
        .filter(Boolean)
        .map((o) => ({
          id: o!.id,
          text: o!.text,
          ...(includeAnswers ? { isCorrect: o!.isCorrect } : {}),
        }));
      const response = attempt.responses.find((r) => r.questionId === q!.id);
      return {
        id: q!.id,
        type: q!.type,
        text: q!.text,
        imagePath: q!.imagePath,
        options,
        selectedOptionIds: (response?.selectedOptionIds as string[] | undefined) ?? [],
        ...(includeAnswers ? { isCorrect: response?.isCorrect ?? null } : {}),
      };
    });

  return {
    id: attempt.id,
    quizId: attempt.quizId,
    quizName: attempt.quiz.name,
    status: attempt.status,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    submittedAt: attempt.submittedAt,
    serverNow: new Date().toISOString(),
    remainingMs: Math.max(0, attempt.deadlineAt.getTime() - Date.now()),
    score: includeScore || includeAnswers ? attempt.score : null,
    maxScore: attempt.maxScore,
    scoreVisible: attempt.quiz.scoreVisible,
    answersVisible: attempt.quiz.answersVisible,
    allowPrevious: attempt.quiz.allowPrevious,
    questions: orderedQuestions,
  };
}
