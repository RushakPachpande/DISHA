import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { env } from '../../config/env.js';

const uploadDir = path.resolve(env.UPLOAD_DIR, 'questions');
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/[^\w.\-]/g, '_')}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new Error('Only image uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

const quizSchema = z.object({
  name: z.string().trim().min(2),
  scheduledDate: z.string().min(8),
  startsAt: z.string().min(8),
  startCutoffAt: z.string().min(8),
  durationSeconds: z.number().int().min(30).max(4 * 60 * 60),
  questionShuffle: z.boolean().optional(),
  optionShuffle: z.boolean().optional(),
  scoreVisible: z.boolean().optional(),
  answersVisible: z.boolean().optional(),
  dailyLeaderboardVisible: z.boolean().optional(),
  overallLeaderboardVisible: z.boolean().optional(),
  dailyGroupLeaderboardVisible: z.boolean().optional(),
  overallGroupLeaderboardVisible: z.boolean().optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});

const questionSchema = z.object({
  type: z.enum(['single_mcq', 'multiple_mcq', 'image_mcq']),
  text: z.string().trim().min(1),
  imagePath: z.string().nullable().optional(),
  marks: z.number().int().min(1).optional(),
  orderIndex: z.number().int().optional(),
  options: z
    .array(
      z.object({
        text: z.string().trim().min(1),
        imagePath: z.string().nullable().optional(),
        isCorrect: z.boolean(),
      }),
    )
    .min(2),
});

export const quizzesRouter = Router();

function quizWindow(quiz: { startsAt: Date; startCutoffAt: Date }) {
  const now = new Date();
  if (now < quiz.startsAt) return 'upcoming';
  if (now <= quiz.startCutoffAt) return 'live';
  return 'ended';
}

quizzesRouter.get('/active', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const quizzes = await prisma.quiz.findMany({
      where: { status: 'published' },
      include: {
        attempts: {
          where: { studentId: req.auth!.sub },
          orderBy: { createdAt: 'desc' },
        },
        _count: { select: { questions: true } },
      },
      orderBy: { scheduledDate: 'desc' },
    });
    res.json({
      quizzes: quizzes.map((q) => ({
        id: q.id,
        name: q.name,
        scheduledDate: q.scheduledDate,
        startsAt: q.startsAt,
        startCutoffAt: q.startCutoffAt,
        durationSeconds: q.durationSeconds,
        window: quizWindow(q),
        questionCount: q._count.questions,
        scoreVisible: q.scoreVisible,
        attempt: q.attempts.find((a) => a.isAuthoritative) ?? q.attempts[0] ?? null,
        reattemptAvailable: q.attempts.some((a) => !a.isAuthoritative) || false,
      })),
    });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.get('/', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const quizzes = await prisma.quiz.findMany({
      include: { _count: { select: { questions: true, attempts: true } } },
      orderBy: { scheduledDate: 'desc' },
    });
    res.json({ quizzes });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post('/', requireAuth, requireAdmin, validateBody(quizSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof quizSchema>;
    const quiz = await prisma.quiz.create({
      data: {
        name: body.name,
        scheduledDate: new Date(body.scheduledDate),
        startsAt: new Date(body.startsAt),
        startCutoffAt: new Date(body.startCutoffAt),
        durationSeconds: body.durationSeconds,
        questionShuffle: body.questionShuffle ?? true,
        optionShuffle: body.optionShuffle ?? true,
        scoreVisible: body.scoreVisible ?? false,
        answersVisible: body.answersVisible ?? false,
        dailyLeaderboardVisible: body.dailyLeaderboardVisible ?? true,
        overallLeaderboardVisible: body.overallLeaderboardVisible ?? true,
        dailyGroupLeaderboardVisible: body.dailyGroupLeaderboardVisible ?? true,
        overallGroupLeaderboardVisible: body.overallGroupLeaderboardVisible ?? true,
        status: body.status ?? 'draft',
      },
    });
    res.status(201).json({ quiz });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.get('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const quiz = await prisma.quiz.findUnique({
      where: { id: req.params.id },
      include: { questions: { include: { options: true }, orderBy: { orderIndex: 'asc' } } },
    });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    res.json({ quiz });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.patch('/:id', requireAuth, requireAdmin, validateBody(quizSchema.partial()), async (req, res, next) => {
  try {
    const existing = await prisma.quiz.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Quiz not found');
    const body = req.body as z.infer<typeof quizSchema>;
    const quiz = await prisma.quiz.update({
      where: { id: existing.id },
      data: {
        ...body,
        ...(body.scheduledDate ? { scheduledDate: new Date(body.scheduledDate) } : {}),
        ...(body.startsAt ? { startsAt: new Date(body.startsAt) } : {}),
        ...(body.startCutoffAt ? { startCutoffAt: new Date(body.startCutoffAt) } : {}),
      },
    });
    res.json({ quiz });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post('/:id/questions', requireAuth, requireAdmin, validateBody(questionSchema), async (req, res, next) => {
  try {
    const quiz = await prisma.quiz.findUnique({ where: { id: req.params.id } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    const body = req.body as z.infer<typeof questionSchema>;
    if (!body.options.some((o) => o.isCorrect)) {
      throw new AppError(400, 'At least one option must be marked correct');
    }
    const count = await prisma.question.count({ where: { quizId: quiz.id } });
    const question = await prisma.question.create({
      data: {
        quizId: quiz.id,
        type: body.type,
        text: body.text,
        imagePath: body.imagePath ?? null,
        marks: body.marks ?? 1,
        orderIndex: body.orderIndex ?? count,
        options: {
          create: body.options.map((o, i) => ({
            text: o.text,
            imagePath: o.imagePath ?? null,
            isCorrect: o.isCorrect,
            orderIndex: i,
          })),
        },
      },
      include: { options: true },
    });
    res.status(201).json({ question });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.patch('/:id/questions/:questionId', requireAuth, requireAdmin, validateBody(questionSchema.partial()), async (req, res, next) => {
  try {
    const question = await prisma.question.findFirst({
      where: { id: req.params.questionId, quizId: req.params.id },
    });
    if (!question) throw new AppError(404, 'Question not found');
    const body = req.body as z.infer<typeof questionSchema>;
    const updated = await prisma.$transaction(async (tx) => {
      if (body.options) {
        await tx.questionOption.deleteMany({ where: { questionId: question.id } });
      }
      return tx.question.update({
        where: { id: question.id },
        data: {
          ...(body.type ? { type: body.type } : {}),
          ...(body.text ? { text: body.text } : {}),
          ...(body.imagePath !== undefined ? { imagePath: body.imagePath } : {}),
          ...(body.marks ? { marks: body.marks } : {}),
          ...(body.options
            ? {
                options: {
                  create: body.options.map((o, i) => ({
                    text: o.text,
                    imagePath: o.imagePath ?? null,
                    isCorrect: o.isCorrect,
                    orderIndex: i,
                  })),
                },
              }
            : {}),
        },
        include: { options: true },
      });
    });
    res.json({ question: updated });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.delete('/:id/questions/:questionId', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    await prisma.question.delete({ where: { id: req.params.questionId } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post('/upload-image', requireAuth, requireAdmin, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new AppError(400, 'Image is required');
    res.json({ path: `/uploads/questions/${req.file.filename}` });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post('/:id/import', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const rows = z
      .array(
        z.object({
          text: z.string(),
          type: z.enum(['single_mcq', 'multiple_mcq', 'image_mcq']).optional(),
          optionA: z.string(),
          optionB: z.string(),
          optionC: z.string().optional().nullable(),
          optionD: z.string().optional().nullable(),
          correct: z.string(),
        }),
      )
      .parse(req.body.questions ?? req.body);
    const quiz = await prisma.quiz.findUnique({ where: { id: req.params.id } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    let created = 0;
    let order = await prisma.question.count({ where: { quizId: quiz.id } });
    for (const row of rows) {
      const opts = [row.optionA, row.optionB, row.optionC, row.optionD].filter(Boolean) as string[];
      const correctLetters = row.correct
        .toUpperCase()
        .split(/[,+]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const letters = ['A', 'B', 'C', 'D'];
      await prisma.question.create({
        data: {
          quizId: quiz.id,
          type: correctLetters.length > 1 ? 'multiple_mcq' : (row.type ?? 'single_mcq'),
          text: row.text,
          orderIndex: order++,
          options: {
            create: opts.map((text, i) => ({
              text,
              isCorrect: correctLetters.includes(letters[i]!),
              orderIndex: i,
            })),
          },
        },
      });
      created += 1;
    }
    res.json({ created });
  } catch (err) {
    next(err);
  }
});
