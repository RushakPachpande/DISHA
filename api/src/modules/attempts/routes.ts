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
import { assertWithinCampusGeofence } from '../../lib/geo.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import { istDisplayDateTime } from '../../lib/ist-date.js';
import {
  contentWhere,
  requireProgramScope,
  resolveStudentProgramScope,
  scopeQuery,
  studentWhere,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { presentAttempt } from '../../lib/present-attempt.js';

const responseSchema = z.object({
  selectedOptionIds: z.array(z.string().uuid()),
});

const startAttemptBodySchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().positive().optional(),
});

const startAttemptSchema = z.preprocess((value) => value ?? {}, startAttemptBodySchema);

export const attemptsRouter = Router();

function serializeReattemptGrant(g: {
  id: string;
  note: string | null;
  mode: string;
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
    mode: g.mode,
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
  validateBody(startAttemptSchema),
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

      if (quiz.requireGeofence) {
        if (!quiz.courseId) {
          throw new AppError(400, 'Quiz program is not configured', 'COURSE_REQUIRED');
        }
        const body = req.body as z.infer<typeof startAttemptBodySchema>;
        if (body.latitude == null || body.longitude == null) {
          throw new AppError(
            400,
            'Location is required to start this quiz on campus.',
            'LOCATION_REQUIRED',
          );
        }
        await assertWithinCampusGeofence(quiz.courseId, {
          latitude: body.latitude,
          longitude: body.longitude,
        });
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
