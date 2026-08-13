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
import { maybeReleaseLeaderboard } from '../../lib/leaderboard.js';

const responseSchema = z.object({
  selectedOptionIds: z.array(z.string().uuid()),
});

const reattemptSchema = z.object({
  studentId: z.string().uuid(),
  quizId: z.string().uuid(),
  note: z.string().max(500).optional(),
});

export const attemptsRouter = Router();

attemptsRouter.post('/start/:quizId', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const quiz = await prisma.quiz.findUnique({ where: { id: req.params.quizId } });
    if (!quiz || quiz.status !== 'published') throw new AppError(404, 'Quiz not found');
    const now = new Date();
    if (now < quiz.startsAt) {
      throw new AppError(400, `Today's quiz will start at ${quiz.startsAt.toISOString()}`, 'NOT_STARTED');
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

    const prior = await prisma.quizAttempt.findFirst({
      where: { studentId: req.auth!.sub, quizId: quiz.id, isAuthoritative: true },
      orderBy: { createdAt: 'desc' },
    });

    if (prior && (prior.status === 'submitted' || prior.status === 'auto_submitted') && !grant) {
      throw new AppError(409, 'You have already completed this quiz', 'ALREADY_ATTEMPTED');
    }

    if (!grant && now > quiz.startCutoffAt) {
      throw new AppError(400, "Today's quiz has ended.", 'CUTOFF_PASSED');
    }

    const orders = await buildAttemptOrders(quiz.id, quiz.questionShuffle, quiz.optionShuffle);
    const startedAt = new Date();
    const attempt = await prisma.$transaction(async (tx) => {
      if (prior && grant) {
        await tx.quizAttempt.update({
          where: { id: prior.id },
          data: { isAuthoritative: false },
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
          reattemptOf: prior && grant ? prior.id : null,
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
});

attemptsRouter.get('/:id', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: req.params.id, studentId: req.auth!.sub },
    });
    if (!attempt) throw new AppError(404, 'Attempt not found');
    const current = await expireIfNeeded(attempt.id);
    if (!current) throw new AppError(404, 'Attempt not found');
    const quiz = await prisma.quiz.findUnique({ where: { id: current.quizId } });
    const reveal = current.status !== 'in_progress';
    res.json({
      attempt: await presentAttempt(current.id, Boolean(reveal && quiz?.answersVisible), quiz?.scoreVisible ?? false),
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
      const attempt = await prisma.quizAttempt.findFirst({
        where: { id: req.params.id, studentId: req.auth!.sub },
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

attemptsRouter.post('/:id/submit', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const attempt = await prisma.quizAttempt.findFirst({
      where: { id: req.params.id, studentId: req.auth!.sub },
    });
    if (!attempt) throw new AppError(404, 'Attempt not found');
    const current = await expireIfNeeded(attempt.id);
    if (!current) throw new AppError(404, 'Attempt not found');
    if (current.status === 'in_progress') {
      await finalizeAttempt(current.id, false);
    }
    const quiz = await prisma.quiz.findUnique({ where: { id: attempt.quizId } });
    await maybeReleaseLeaderboard(attempt.quizId);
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
});

attemptsRouter.post('/reattempt', requireAuth, requireAdmin, validateBody(reattemptSchema), async (req, res, next) => {
  try {
    const { studentId, quizId, note } = req.body as z.infer<typeof reattemptSchema>;
    const attempt = await prisma.quizAttempt.findFirst({
      where: { studentId, quizId, isAuthoritative: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!attempt) throw new AppError(404, 'No attempt found for this student and quiz');
    if (attempt.status === 'in_progress') {
      throw new AppError(409, 'Student still has an active attempt');
    }
    await prisma.quizAttempt.update({
      where: { id: attempt.id },
      data: { isAuthoritative: false },
    });
    const grant = await prisma.reattemptGrant.create({
      data: { studentId, quizId, note: note ?? null },
    });
    await prisma.quiz.update({
      where: { id: quizId },
      data: { leaderboardReleasedAt: null },
    });
    res.json({ grant });
  } catch (err) {
    next(err);
  }
});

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
    where: { id: { in: attempt.questionOrder } },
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
          imagePath: o!.imagePath,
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
    questions: orderedQuestions,
  };
}
