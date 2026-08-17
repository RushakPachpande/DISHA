import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { sendTabularExport } from '../../lib/tabular-export.js';

const MIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_WINDOW_MS = 8 * 60 * 60 * 1000;
const ANSWER_MAX = 4000;

const reflectionSchema = z.object({
  title: z.string().trim().min(2).max(160),
  scheduledDate: z.string().min(8),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});

const questionSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  orderIndex: z.number().int().optional(),
  required: z.boolean().optional(),
});

const submitSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        text: z.string().max(ANSWER_MAX),
      }),
    )
    .min(1),
});

function ymdIst(d: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function scheduledYmd(value: string | Date) {
  if (typeof value === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    if (m) return m[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return ymdIst(d);
}

function assertWindow(scheduledDate: string | Date, startsAt: Date, endsAt: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new AppError(400, 'Enter valid starts at and ends at times');
  }
  const diff = endsAt.getTime() - startsAt.getTime();
  if (diff < MIN_WINDOW_MS) {
    throw new AppError(400, 'Ends at must be at least 5 minutes after starts at');
  }
  if (diff > MAX_WINDOW_MS) {
    throw new AppError(400, 'Ends at must be within 8 hours of starts at');
  }
  const day = scheduledYmd(scheduledDate);
  if (!day || ymdIst(startsAt) !== day || ymdIst(endsAt) !== day) {
    throw new AppError(400, 'Starts at and ends at must fall on the scheduled date');
  }
}

function reflectionWindow(row: { startsAt: Date; endsAt: Date }) {
  const now = new Date();
  if (now < row.startsAt) return 'upcoming' as const;
  if (now <= row.endsAt) return 'live' as const;
  return 'ended' as const;
}

export const reflectionsRouter = Router();

reflectionsRouter.get('/active', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const studentId = req.auth!.sub;
    const rows = await prisma.reflection.findMany({
      where: { status: { in: ['published', 'closed'] } },
      include: {
        questions: { select: { id: true } },
        submissions: { where: { studentId }, take: 1, select: { id: true, submittedAt: true } },
      },
      orderBy: { scheduledDate: 'desc' },
    });
    res.json({
      reflections: rows.map((row) => ({
        id: row.id,
        title: row.title,
        scheduledDate: row.scheduledDate,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        status: row.status,
        window: reflectionWindow(row),
        questionCount: row.questions.length,
        submitted: Boolean(row.submissions[0]),
        submittedAt: row.submissions[0]?.submittedAt ?? null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

reflectionsRouter.get('/', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const reflections = await prisma.reflection.findMany({
      include: { _count: { select: { questions: true, submissions: true } } },
      orderBy: { scheduledDate: 'desc' },
    });
    res.json({ reflections });
  } catch (err) {
    next(err);
  }
});

reflectionsRouter.post('/', requireAuth, requireAdmin, validateBody(reflectionSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof reflectionSchema>;
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    assertWindow(body.scheduledDate, startsAt, endsAt);
    const reflection = await prisma.reflection.create({
      data: {
        title: body.title,
        scheduledDate: new Date(body.scheduledDate),
        startsAt,
        endsAt,
        status: body.status ?? 'draft',
      },
    });
    res.status(201).json({ reflection });
  } catch (err) {
    next(err);
  }
});

reflectionsRouter.get(
  '/admin/:id/responses',
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const reflection = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          submissions: {
            include: {
              student: { select: { id: true, fullName: true, email: true } },
              answers: true,
            },
            orderBy: { submittedAt: 'desc' },
          },
        },
      });
      if (!reflection) throw new AppError(404, 'Reflection not found');
      res.json({
        reflection: {
          id: reflection.id,
          title: reflection.title,
          questions: reflection.questions,
          submissions: reflection.submissions.map((sub) => ({
            id: sub.id,
            submittedAt: sub.submittedAt,
            student: sub.student,
            answers: sub.answers,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.get('/admin/:id/export', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const reflection = await prisma.reflection.findUnique({
      where: { id: req.params.id },
      include: {
        questions: { orderBy: { orderIndex: 'asc' } },
        submissions: {
          include: {
            student: { select: { fullName: true, email: true, phone: true } },
            answers: true,
          },
          orderBy: { submittedAt: 'asc' },
        },
      },
    });
    if (!reflection) throw new AppError(404, 'Reflection not found');
    const rows = reflection.submissions.map((sub) => {
      const answersByQuestion = Object.fromEntries(sub.answers.map((a) => [a.questionId, a.text]));
      const row: Record<string, unknown> = {
        Student: sub.student.fullName ?? '',
        Email: sub.student.email,
        Phone: sub.student.phone,
        SubmittedAt: sub.submittedAt.toISOString(),
      };
      reflection.questions.forEach((q, i) => {
        row[`Q${i + 1}`] = answersByQuestion[q.id] ?? '';
      });
      return row;
    });
    await sendTabularExport(
      res,
      rows,
      `reflection-${reflection.title}`,
      String(req.query.format ?? 'xlsx'),
    );
  } catch (err) {
    next(err);
  }
});

reflectionsRouter.get('/:id', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const reflection = await prisma.reflection.findUnique({
      where: { id: req.params.id },
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    if (!reflection) throw new AppError(404, 'Reflection not found');

    if (req.auth?.role === 'admin') {
      const count = await prisma.reflectionSubmission.count({ where: { reflectionId: reflection.id } });
      res.json({
        reflection: { ...reflection, _count: { questions: reflection.questions.length, submissions: count } },
      });
      return;
    }

    if (req.auth?.role !== 'student') throw new AppError(403, 'Forbidden');
    if (reflection.status === 'draft') throw new AppError(404, 'Reflection not found');

    const studentId = req.auth.sub;
    const submission = await prisma.reflectionSubmission.findUnique({
      where: { reflectionId_studentId: { reflectionId: reflection.id, studentId } },
      include: { answers: true },
    });
    const window = reflectionWindow(reflection);
    const canViewQuestions = Boolean(submission) || window === 'live';
    res.json({
      reflection: {
        id: reflection.id,
        title: reflection.title,
        scheduledDate: reflection.scheduledDate,
        startsAt: reflection.startsAt,
        endsAt: reflection.endsAt,
        status: reflection.status,
        window,
        submitted: Boolean(submission),
        submittedAt: submission?.submittedAt ?? null,
        questions: canViewQuestions
          ? reflection.questions.map((q) => ({
              id: q.id,
              text: q.text,
              orderIndex: q.orderIndex,
              required: q.required,
              answer: submission?.answers.find((a) => a.questionId === q.id)?.text ?? '',
            }))
          : [],
      },
    });
  } catch (err) {
    next(err);
  }
});

reflectionsRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  validateBody(reflectionSchema.partial()),
  async (req, res, next) => {
    try {
      const existing = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: { _count: { select: { questions: true } } },
      });
      if (!existing) throw new AppError(404, 'Reflection not found');
      const body = req.body as z.infer<typeof reflectionSchema>;
      const windowTouched = body.scheduledDate != null || body.startsAt != null || body.endsAt != null;
      const startsAt = body.startsAt ? new Date(body.startsAt) : existing.startsAt;
      const endsAt = body.endsAt ? new Date(body.endsAt) : existing.endsAt;
      if (windowTouched) {
        assertWindow(body.scheduledDate ?? existing.scheduledDate, startsAt, endsAt);
      }
      if (body.status === 'published' && existing._count.questions < 1) {
        throw new AppError(400, 'Add at least one question before publishing');
      }
      const reflection = await prisma.reflection.update({
        where: { id: existing.id },
        data: {
          ...body,
          ...(body.scheduledDate ? { scheduledDate: new Date(body.scheduledDate) } : {}),
          ...(body.startsAt ? { startsAt } : {}),
          ...(body.endsAt ? { endsAt } : {}),
        },
        include: { questions: { orderBy: { orderIndex: 'asc' } }, _count: { select: { questions: true, submissions: true } } },
      });
      res.json({ reflection });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/:id/questions',
  requireAuth,
  requireAdmin,
  validateBody(questionSchema),
  async (req, res, next) => {
    try {
      const reflection = await prisma.reflection.findUnique({ where: { id: req.params.id } });
      if (!reflection) throw new AppError(404, 'Reflection not found');
      const body = req.body as z.infer<typeof questionSchema>;
      const count = await prisma.reflectionQuestion.count({ where: { reflectionId: reflection.id } });
      const question = await prisma.reflectionQuestion.create({
        data: {
          reflectionId: reflection.id,
          text: body.text,
          required: body.required ?? true,
          orderIndex: body.orderIndex ?? count,
        },
      });
      res.status(201).json({ question });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.patch(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  validateBody(questionSchema.partial()),
  async (req, res, next) => {
    try {
      const question = await prisma.reflectionQuestion.findFirst({
        where: { id: req.params.questionId, reflectionId: req.params.id },
      });
      if (!question) throw new AppError(404, 'Question not found');
      const body = req.body as z.infer<typeof questionSchema>;
      const updated = await prisma.reflectionQuestion.update({
        where: { id: question.id },
        data: {
          ...(body.text != null ? { text: body.text } : {}),
          ...(body.required != null ? { required: body.required } : {}),
          ...(body.orderIndex != null ? { orderIndex: body.orderIndex } : {}),
        },
      });
      res.json({ question: updated });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.delete(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const question = await prisma.reflectionQuestion.findFirst({
        where: { id: req.params.questionId, reflectionId: req.params.id },
      });
      if (!question) throw new AppError(404, 'Question not found');
      await prisma.reflectionQuestion.delete({ where: { id: question.id } });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/:id/submit',
  requireAuth,
  requireStudent,
  validateBody(submitSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const studentId = req.auth!.sub;
      const reflection = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: { questions: { orderBy: { orderIndex: 'asc' } } },
      });
      if (!reflection || reflection.status === 'draft') throw new AppError(404, 'Reflection not found');
      if (reflection.status === 'closed' || reflectionWindow(reflection) !== 'live') {
        throw new AppError(400, 'This reflection is not open for responses');
      }
      const existing = await prisma.reflectionSubmission.findUnique({
        where: { reflectionId_studentId: { reflectionId: reflection.id, studentId } },
      });
      if (existing) throw new AppError(409, 'You have already submitted this reflection');

      const body = req.body as z.infer<typeof submitSchema>;
      const answersById = new Map(body.answers.map((a) => [a.questionId, a.text.trim()]));
      const unknown = [...answersById.keys()].filter((id) => !reflection.questions.some((q) => q.id === id));
      if (unknown.length) throw new AppError(400, 'One or more answers do not match this reflection');

      for (const question of reflection.questions) {
        const text = answersById.get(question.id) ?? '';
        if (question.required && !text) {
          throw new AppError(400, 'Answer all required questions');
        }
      }

      const submission = await prisma.reflectionSubmission.create({
        data: {
          reflectionId: reflection.id,
          studentId,
          answers: {
            create: reflection.questions.map((q) => ({
              questionId: q.id,
              text: answersById.get(q.id) ?? '',
            })),
          },
        },
        include: { answers: true },
      });
      res.status(201).json({ submission });
    } catch (err) {
      next(err);
    }
  },
);
