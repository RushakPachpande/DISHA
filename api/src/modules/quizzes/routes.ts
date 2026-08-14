import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { env } from '../../config/env.js';
import { hasTodayAttendanceMarked } from '../../lib/attendance.js';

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

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    const ok =
      name.endsWith('.xlsx') ||
      name.endsWith('.csv') ||
      file.mimetype.includes('spreadsheet') ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/vnd.ms-excel';
    if (!ok) {
      cb(new Error('Only Excel or CSV files are allowed'));
      return;
    }
    cb(null, true);
  },
});

const quizSchema = z.object({
  name: z.string().trim().min(2),
  scheduledDate: z.string().min(8),
  startsAt: z.string().min(8),
  endsAt: z.string().min(8),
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
  active: z.boolean().optional(),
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

const importRowSchema = z.object({
  text: z.string().trim().min(1),
  type: z.enum(['single_mcq', 'multiple_mcq', 'image_mcq']).optional(),
  optionA: z.string().optional().nullable(),
  optionB: z.string().optional().nullable(),
  optionC: z.string().optional().nullable(),
  optionD: z.string().optional().nullable(),
  correct: z.string().min(1),
});

type ImportRow = z.infer<typeof importRowSchema>;

function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (typeof value === 'object' && 'text' in value && typeof (value as { text: unknown }).text === 'string') {
    return (value as { text: string }).text.trim();
  }
  return String(value).trim();
}

function headerKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_]+/g, '');
}

async function parseImportFile(file: Express.Multer.File): Promise<ImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  const name = file.originalname.toLowerCase();
  const buffer = Buffer.from(file.buffer);
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(400, 'The file has no worksheet');

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });

  const alias: Record<string, keyof ImportRow | 'skip'> = {
    text: 'text',
    question: 'text',
    type: 'type',
    optiona: 'optionA',
    optionb: 'optionB',
    optionc: 'optionC',
    optiond: 'optionD',
    correct: 'correct',
    answer: 'correct',
  };

  const rows: ImportRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw: Record<string, string> = {};
    row.eachCell((cell, col) => {
      const key = alias[headers[col] ?? ''];
      if (!key || key === 'skip') return;
      raw[key] = cellText(cell.value);
    });
    if (!raw.text) return;
    const typeValues = ['single_mcq', 'multiple_mcq', 'image_mcq'] as const;
    const type = typeValues.includes(raw.type as (typeof typeValues)[number])
      ? (raw.type as ImportRow['type'])
      : undefined;
    rows.push({
      text: raw.text,
      type,
      optionA: raw.optionA || null,
      optionB: raw.optionB || null,
      optionC: raw.optionC || null,
      optionD: raw.optionD || null,
      correct: raw.correct ?? '',
    });
  });
  return rows;
}

async function importQuestionRows(quizId: string, rows: ImportRow[]) {
  const issues: string[] = [];
  let created = 0;
  let order = await prisma.question.count({ where: { quizId } });
  const letters = ['A', 'B', 'C', 'D'] as const;

  for (const [i, raw] of rows.entries()) {
    const parsed = importRowSchema.safeParse(raw);
    if (!parsed.success) {
      issues.push(`Row ${i + 1}: ${parsed.error.issues[0]?.message ?? 'invalid row'}`);
      continue;
    }
    const row = parsed.data;
    const opts = [row.optionA, row.optionB, row.optionC, row.optionD]
      .map((s) => (s ?? '').trim())
      .filter(Boolean);
    if (opts.length < 2) {
      issues.push(`Row ${i + 1}: add at least two options`);
      continue;
    }
    const correctLetters = row.correct
      .toUpperCase()
      .split(/[,+]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const options = opts.map((text, idx) => ({
      text,
      isCorrect: correctLetters.includes(letters[idx]!),
      orderIndex: idx,
    }));
    if (!options.some((o) => o.isCorrect)) {
      issues.push(`Row ${i + 1}: mark at least one correct option (e.g. A or A,C)`);
      continue;
    }
    const type =
      row.type ?? (correctLetters.length > 1 ? 'multiple_mcq' : 'single_mcq');
    try {
      await prisma.question.create({
        data: {
          quizId,
          type,
          text: row.text,
          orderIndex: order++,
          options: { create: options },
        },
      });
      created += 1;
    } catch {
      issues.push(`Row ${i + 1}: could not save question`);
    }
  }

  return { created, issues };
}

export const quizzesRouter = Router();

const MIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_WINDOW_MS = 8 * 60 * 60 * 1000;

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

function assertQuizWindow(scheduledDate: string | Date, startsAt: Date, endsAt: Date) {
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

function quizWindow(quiz: { startsAt: Date; endsAt: Date }) {
  const now = new Date();
  if (now < quiz.startsAt) return 'upcoming';
  if (now <= quiz.endsAt) return 'live';
  return 'ended';
}

quizzesRouter.get('/active', requireAuth, requireStudent, async (req: AuthedRequest, res, next) => {
  try {
    const attendanceMarkedToday = await hasTodayAttendanceMarked(req.auth!.sub);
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
      attendanceMarkedToday,
      quizzes: quizzes.map((q) => ({
        id: q.id,
        name: q.name,
        scheduledDate: q.scheduledDate,
        startsAt: q.startsAt,
        endsAt: q.endsAt,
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
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    assertQuizWindow(body.scheduledDate, startsAt, endsAt);
    const quiz = await prisma.quiz.create({
      data: {
        name: body.name,
        scheduledDate: new Date(body.scheduledDate),
        startsAt,
        endsAt,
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
    const windowTouched =
      body.scheduledDate != null || body.startsAt != null || body.endsAt != null;
    const startsAt = body.startsAt ? new Date(body.startsAt) : existing.startsAt;
    const endsAt = body.endsAt ? new Date(body.endsAt) : existing.endsAt;
    if (windowTouched) {
      assertQuizWindow(body.scheduledDate ?? existing.scheduledDate, startsAt, endsAt);
    }
    const quiz = await prisma.quiz.update({
      where: { id: existing.id },
      data: {
        ...body,
        ...(body.scheduledDate ? { scheduledDate: new Date(body.scheduledDate) } : {}),
        ...(body.startsAt ? { startsAt } : {}),
        ...(body.endsAt ? { endsAt } : {}),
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
        active: body.active ?? true,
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
    if (body.options && !body.options.some((o) => o.isCorrect)) {
      throw new AppError(400, 'At least one option must be marked correct');
    }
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
          ...(body.active !== undefined ? { active: body.active } : {}),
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
    const question = await prisma.question.findFirst({
      where: { id: req.params.questionId, quizId: req.params.id },
    });
    if (!question) throw new AppError(404, 'Question not found');
    await prisma.question.delete({ where: { id: question.id } });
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

quizzesRouter.get('/:id/questions/sample.xlsx', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const quiz = await prisma.quiz.findUnique({ where: { id: req.params.id } });
    if (!quiz) throw new AppError(404, 'Quiz not found');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Questions');
    sheet.columns = [
      { header: 'text', key: 'text', width: 48 },
      { header: 'type', key: 'type', width: 16 },
      { header: 'optionA', key: 'optionA', width: 28 },
      { header: 'optionB', key: 'optionB', width: 28 },
      { header: 'optionC', key: 'optionC', width: 28 },
      { header: 'optionD', key: 'optionD', width: 28 },
      { header: 'correct', key: 'correct', width: 12 },
    ];
    sheet.addRow({
      text: 'What is marketing?',
      type: 'single_mcq',
      optionA: 'Selling only',
      optionB: 'Creating customer value',
      optionC: 'Accounting',
      optionD: 'Hiring',
      correct: 'B',
    });
    sheet.getRow(1).font = { bold: true };
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="quiz-questions-sample.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

quizzesRouter.post(
  '/:id/import',
  requireAuth,
  requireAdmin,
  importUpload.single('file'),
  async (req, res, next) => {
    try {
      const quiz = await prisma.quiz.findUnique({ where: { id: req.params.id } });
      if (!quiz) throw new AppError(404, 'Quiz not found');

      let rows: ImportRow[];
      if (req.file) {
        rows = await parseImportFile(req.file);
      } else {
        const parsed = z.array(importRowSchema).safeParse(req.body.questions ?? req.body);
        if (!parsed.success) {
          throw new AppError(400, 'Provide a file or a questions array');
        }
        rows = parsed.data;
      }
      if (rows.length === 0) {
        throw new AppError(400, 'No questions found in the import');
      }
      const result = await importQuestionRows(quiz.id, rows);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);
