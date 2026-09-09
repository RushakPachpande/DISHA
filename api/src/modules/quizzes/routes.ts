import { Router } from 'express';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  emptyImportMessage,
  excelOrCsvRejectedMessage,
  formatImportIssue,
  imageUploadRejectedMessage,
  noWorksheetMessage,
} from '../../lib/user-facing-error.js';
import { validateBody } from '../../middleware/validate.js';
import {
  AuthedRequest,
  requireAdmin,
  requireAdminOrChairman,
  requireAuth,
  requireStudent,
} from '../../middleware/auth.js';
import { hasTodayAttendanceMarked } from '../../lib/attendance.js';
import { quizResultsExport } from '../../lib/quiz-export.js';
import { presentAttempt } from '../../lib/present-attempt.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { writeAudit } from '../../lib/audit.js';
import { invalidateOverallIndividualCache } from '../../lib/leaderboard.js';
import { scheduleDailyScoreRefresh } from '../../lib/daily-score-engine.js';
import { expireIfNeeded } from '../../lib/attempt-lifecycle.js';
import { assertDevMode } from '../../lib/dev-prune.js';
import { realStudentWhere } from '../../lib/real-student.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import {
  calendarYmd,
  istWindowFromInput,
  istYmd,
  serializeIstWindow,
  withIstWindow,
} from '../../lib/ist-date.js';
import {
  assertCourseResource,
  assertStudentInScope,
  contentWhere,
  contentWhereFilter,
  filterQuery,
  requireProgramFilter,
  requireProgramScope,
  resolveStudentProgramScope,
  scopeQuery,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import {
  ensureQuestionsMediaDir,
  questionMediaPublicPath,
  questionsMediaDir,
  resolveQuestionImage,
} from '../../lib/question-media.js';
import { emitInvalidate, emitQuizChanged } from '../../socket/emitter.js';

ensureQuestionsMediaDir();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, questionsMediaDir()),
    filename: (_req, file, cb) =>
      cb(null, `${Date.now()}-${file.originalname.replace(/[^\w.-]/g, '_')}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new AppError(400, imageUploadRejectedMessage(file.originalname)));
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
      cb(new AppError(400, excelOrCsvRejectedMessage(file.originalname)));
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
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  endTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  durationSeconds: z
    .number()
    .int()
    .min(30)
    .max(4 * 60 * 60),
  requireAttendance: z.boolean().optional(),
  requireGeofence: z.boolean().optional(),
  allowPrevious: z.boolean().optional(),
  questionShuffle: z.boolean().optional(),
  optionShuffle: z.boolean().optional(),
  scoreVisible: z.boolean().optional(),
  answersVisible: z.boolean().optional(),
  dailyLeaderboardVisible: z.boolean().optional(),
  overallLeaderboardVisible: z.boolean().optional(),
  dailyGroupLeaderboardVisible: z.boolean().optional(),
  overallGroupLeaderboardVisible: z.boolean().optional(),
  countsForGroupLeaderboard: z.boolean().optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});

const questionSchema = z.object({
  type: z.enum(['single_mcq', 'multiple_mcq']),
  text: z.string().trim().min(1),
  imagePath: z.string().nullable().optional(),
  marks: z.number().int().min(1).optional(),
  orderIndex: z.number().int().optional(),
  active: z.boolean().optional(),
  options: z
    .array(
      z.object({
        text: z.string().trim().min(1),
        isCorrect: z.boolean(),
      }),
    )
    .min(2),
});

const importRowSchema = z.object({
  text: z.string().trim().min(1),
  type: z.enum(['single_mcq', 'multiple_mcq']).optional(),
  quiz: z.string().optional().nullable(),
  image: z.string().optional().nullable(),
  optionA: z.string().optional().nullable(),
  optionB: z.string().optional().nullable(),
  optionC: z.string().optional().nullable(),
  optionD: z.string().optional().nullable(),
  correct: z.string().min(1),
});

type ImportRow = z.infer<typeof importRowSchema>;
type ParsedImportRow = ImportRow & { sheetRow: number };

type ImportTargetQuiz = { id: string; name: string };

const IMPORT_COLUMN_LABELS: Record<string, string> = {
  text: 'text / Question',
  type: 'type',
  quiz: 'quiz',
  image: 'image',
  optionA: 'OptionA',
  optionB: 'OptionB',
  optionC: 'OptionC',
  optionD: 'OptionD',
  correct: 'Correct',
};

function zodImportIssueMessage(sheetRow: number, err: z.ZodError): string {
  const issue = err.issues[0];
  const key = issue?.path?.[0] != null ? String(issue.path[0]) : undefined;
  const column = key ? (IMPORT_COLUMN_LABELS[key] ?? key) : undefined;
  return formatImportIssue({
    sheetRow,
    column,
    problem: issue?.message ?? 'This row is invalid',
    expected: 'Fill required columns using Sample Excel as a guide',
  });
}

function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (
    typeof value === 'object' &&
    'text' in value &&
    typeof (value as { text: unknown }).text === 'string'
  ) {
    return (value as { text: string }).text.trim();
  }
  return String(value).trim();
}

function headerKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '');
}

function normalizeImportType(raw?: string): ImportRow['type'] {
  if (raw === 'single_mcq' || raw === 'multiple_mcq') return raw;
  return undefined;
}

/** Empty quiz cell → destination quiz. Otherwise must match destination id or name. */
function rowMatchesDestinationQuiz(
  rowQuiz: string | null | undefined,
  quiz: ImportTargetQuiz,
): { ok: true } | { ok: false; label: string } {
  const value = (rowQuiz ?? '').trim();
  if (!value) return { ok: true };
  if (value === quiz.id) return { ok: true };
  if (value.toLowerCase() === quiz.name.trim().toLowerCase()) return { ok: true };
  return { ok: false, label: value };
}

function normalizeQuestionImagePath(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  const resolved = resolveQuestionImage(value);
  if (resolved.imagePath) return resolved.imagePath;
  if (
    value.startsWith('/media/questions/') ||
    /^[a-zA-Z0-9._-]+\.(png|jpe?g|gif|webp|svg)$/i.test(value)
  ) {
    return questionMediaPublicPath(value);
  }
  return null;
}

async function parseImportFile(file: Express.Multer.File): Promise<ParsedImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  const name = file.originalname.toLowerCase();
  const buffer = Buffer.from(file.buffer);
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(400, noWorksheetMessage());

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });

  const alias: Record<string, keyof ImportRow | 'skip'> = {
    text: 'text',
    question: 'text',
    type: 'type',
    quiz: 'quiz',
    quizname: 'quiz',
    quizid: 'quiz',
    image: 'image',
    imagepath: 'image',
    imageurl: 'image',
    imagelink: 'image',
    optiona: 'optionA',
    optionb: 'optionB',
    optionc: 'optionC',
    optiond: 'optionD',
    correct: 'correct',
    answer: 'correct',
  };

  const rows: ParsedImportRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw: Record<string, string> = {};
    row.eachCell((cell, col) => {
      const key = alias[headers[col] ?? ''];
      if (!key || key === 'skip') return;
      raw[key] = cellText(cell.value);
    });
    if (!raw.text) return;
    rows.push({
      text: raw.text,
      type: normalizeImportType(raw.type),
      quiz: raw.quiz || null,
      image: raw.image || null,
      optionA: raw.optionA || null,
      optionB: raw.optionB || null,
      optionC: raw.optionC || null,
      optionD: raw.optionD || null,
      correct: raw.correct ?? '',
      sheetRow: rowNumber,
    });
  });
  return rows;
}

async function importQuestionRows(quiz: ImportTargetQuiz, rows: ParsedImportRow[]) {
  const issues: string[] = [];
  let created = 0;
  let skippedWrongQuiz = 0;
  let order = await prisma.question.count({ where: { quizId: quiz.id } });
  const letters = ['A', 'B', 'C', 'D'] as const;

  for (const raw of rows) {
    const sheetRow = raw.sheetRow;
    const { sheetRow: _sheetRow, ...rowFields } = raw;
    const parsed = importRowSchema.safeParse(rowFields);
    if (!parsed.success) {
      issues.push(zodImportIssueMessage(sheetRow, parsed.error));
      continue;
    }
    const row = parsed.data;
    const quizMatch = rowMatchesDestinationQuiz(row.quiz, quiz);
    if (!quizMatch.ok) {
      skippedWrongQuiz += 1;
      issues.push(
        formatImportIssue({
          sheetRow,
          column: 'quiz',
          value: quizMatch.label,
          problem: `does not match this quiz (“${quiz.name}”); this row was skipped`,
          expected: `Leave quiz blank, or set it to “${quiz.name}” (or this quiz’s id), then import only on the matching quiz`,
        }),
      );
      continue;
    }
    const opts = [row.optionA, row.optionB, row.optionC, row.optionD]
      .map((s) => (s ?? '').trim())
      .filter(Boolean);
    if (opts.length < 2) {
      issues.push(
        formatImportIssue({
          sheetRow,
          column: 'OptionA–OptionD',
          problem: 'fewer than two options are filled',
          expected: 'Provide at least two option texts (e.g. OptionA and OptionB)',
          example: 'OptionA=Red, OptionB=Blue',
        }),
      );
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
      issues.push(
        formatImportIssue({
          sheetRow,
          column: 'Correct',
          value: row.correct,
          problem: 'no valid correct option letter matches the filled options',
          expected: 'Use letters that match filled options (A–D)',
          example: 'A or A,C for multi-select',
        }),
      );
      continue;
    }
    const type = row.type ?? (correctLetters.length > 1 ? 'multiple_mcq' : 'single_mcq');
    const resolved = resolveQuestionImage(row.image);
    if (resolved.issue) {
      issues.push(
        formatImportIssue({
          sheetRow,
          column: 'image',
          value: row.image ?? undefined,
          problem: `${resolved.issue} (question text was kept; image was skipped)`,
          expected: 'Use a valid uploaded image filename or https URL, or leave image blank',
        }),
      );
    }
    try {
      await prisma.question.create({
        data: {
          quizId: quiz.id,
          type,
          text: row.text,
          imagePath: resolved.imagePath,
          orderIndex: order++,
          options: { create: options },
        },
      });
      created += 1;
    } catch {
      issues.push(
        formatImportIssue({
          sheetRow,
          column: 'text',
          value: row.text,
          problem: 'could not save this question (database error)',
          expected: 'Fix any unusual characters, then try importing this row again',
        }),
      );
    }
  }

  return { created, skippedWrongQuiz, issues, quizId: quiz.id, quizName: quiz.name };
}

export const quizzesRouter = Router();

const MIN_WINDOW_MS = 5 * 60 * 1000;

function assertQuizWindow(scheduledDate: string | Date, startsAt: Date, endsAt: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new AppError(400, 'Enter valid starts at and ends at times');
  }
  const diff = endsAt.getTime() - startsAt.getTime();
  if (diff < MIN_WINDOW_MS) {
    throw new AppError(400, 'Ends at must be at least 5 minutes after starts at');
  }
  const day = calendarYmd(scheduledDate);
  if (!day || istYmd(startsAt) !== day || istYmd(endsAt) !== day) {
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
    const studentId = req.auth!.sub;
    const scope = await resolveStudentProgramScope(studentId);
    const attendanceMarkedToday = await hasTodayAttendanceMarked(studentId);
    const quizzes = await prisma.quiz.findMany({
      where: {
        ...contentWhere(scope),
        OR: [
          { status: 'published' },
          {
            status: 'closed',
            reattemptGrants: { some: { studentId, consumedAt: null } },
          },
          {
            status: 'closed',
            attempts: { some: { studentId, status: 'in_progress' } },
          },
        ],
      },
      include: {
        attempts: {
          where: { studentId },
          orderBy: { createdAt: 'desc' },
        },
        reattemptGrants: {
          where: { studentId, consumedAt: null },
          take: 1,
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
        ...serializeIstWindow(q),
        durationSeconds: q.durationSeconds,
        requireAttendance: q.requireAttendance,
        requireGeofence: q.requireGeofence,
        allowPrevious: q.allowPrevious,
        window: quizWindow(q),
        questionCount: q._count.questions,
        scoreVisible: q.scoreVisible,
        answersVisible: q.answersVisible,
        attempt: q.attempts.find((a) => a.isAuthoritative) ?? q.attempts[0] ?? null,
        reattemptAvailable: q.reattemptGrants.length > 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

quizzesRouter.get(
  '/',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const quizzes = await prisma.quiz.findMany({
        where: contentWhereFilter(filter),
        include: { _count: { select: { questions: true, attempts: true } } },
        orderBy: { scheduledDate: 'desc' },
      });
      res.json({ quizzes: quizzes.map(withIstWindow) });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(quizSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const body = req.body as z.infer<typeof quizSchema>;
      const { date, startsAt, endsAt, ymd } = istWindowFromInput(body);
      assertQuizWindow(ymd, startsAt, endsAt);
      const quiz = await prisma.quiz.create({
        data: {
          courseId: scope.courseId,
          name: body.name,
          scheduledDate: date,
          startsAt,
          endsAt,
          durationSeconds: body.durationSeconds,
          requireAttendance: body.requireAttendance ?? true,
          requireGeofence: body.requireGeofence ?? false,
          allowPrevious: body.allowPrevious ?? false,
          questionShuffle: body.questionShuffle ?? true,
          optionShuffle: body.optionShuffle ?? true,
          scoreVisible: body.scoreVisible ?? false,
          answersVisible: body.answersVisible ?? false,
          dailyLeaderboardVisible: body.dailyLeaderboardVisible ?? true,
          overallLeaderboardVisible: body.overallLeaderboardVisible ?? true,
          dailyGroupLeaderboardVisible: body.dailyGroupLeaderboardVisible ?? true,
          overallGroupLeaderboardVisible: body.overallGroupLeaderboardVisible ?? true,
          countsForGroupLeaderboard: body.countsForGroupLeaderboard ?? true,
          status: body.status ?? 'draft',
        },
      });
      emitQuizChanged({ quizId: quiz.id, courseId: quiz.courseId, status: quiz.status });
      res.status(201).json({ quiz: withIstWindow(quiz) });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/admin/:id/export',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );
      const format = String(req.query.format ?? 'xlsx');
      if (format !== 'xlsx' && format !== 'csv') {
        throw new AppError(400, 'Format must be xlsx or csv');
      }
      const { rows, filename } = await quizResultsExport(req.params.id);
      await sendTabularExport(res, rows, filename, format);
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/admin/:id/responses',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: { id: true, name: true, status: true, scheduledDate: true, courseId: true },
        }),
      );

      const attempts = await prisma.quizAttempt.findMany({
        where: {
          quizId: quiz.id,
          isAuthoritative: true,
          student: realStudentWhere,
        },
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              group: { select: { name: true } },
            },
          },
        },
        orderBy: [{ submittedAt: 'desc' }, { startedAt: 'desc' }],
      });

      const freshAttempts = await Promise.all(
        attempts.map(async (attempt) => {
          if (attempt.status !== 'in_progress') return attempt;
          const expired = await expireIfNeeded(attempt.id);
          if (!expired || expired.id !== attempt.id) return attempt;
          if (expired.status === 'in_progress') return attempt;
          return {
            ...attempt,
            status: expired.status,
            score: expired.score,
            maxScore: expired.maxScore,
            submittedAt: expired.submittedAt,
          };
        }),
      );

      res.json({
        quiz: {
          id: quiz.id,
          name: quiz.name,
          status: quiz.status,
          scheduledDate: quiz.scheduledDate,
        },
        attempts: freshAttempts.map((attempt) => ({
          id: attempt.id,
          status: attempt.status,
          score: attempt.score,
          maxScore: attempt.maxScore,
          startedAt: attempt.startedAt,
          submittedAt: attempt.submittedAt,
          disqualified: attempt.disqualified,
          disqualifiedAt: attempt.disqualifiedAt,
          disqualifiedNote: attempt.disqualifiedNote,
          student: {
            id: attempt.student.id,
            fullName: attempt.student.fullName,
            email: attempt.student.email,
            groupName: attempt.student.group?.name ?? null,
          },
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/admin/:id/attempts/:attemptId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: { id: true, courseId: true },
        }),
      );
      const attempt = await prisma.quizAttempt.findFirst({
        where: {
          id: req.params.attemptId,
          quizId: quiz.id,
          student: realStudentWhere,
        },
        select: { id: true, status: true },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');
      if (attempt.status === 'in_progress') {
        await expireIfNeeded(attempt.id);
      }
      res.json({
        attempt: await presentAttempt(attempt.id, true, true),
      });
    } catch (err) {
      next(err);
    }
  },
);

const quizReattemptSchema = z
  .object({
    mode: z.enum(['continue', 'restart']),
    note: z.string().trim().min(1).max(500),
    studentId: z.string().uuid().optional(),
    studentIds: z.array(z.string().uuid()).min(1).optional(),
    all: z.literal(true).optional(),
  })
  .refine(
    (value) => Boolean(value.studentId) || Boolean(value.studentIds?.length) || value.all === true,
    {
      message: 'Select at least one student',
    },
  );

quizzesRouter.get(
  '/admin/:id/reattempts',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: { id: true, courseId: true },
        }),
      );
      const grants = await prisma.reattemptGrant.findMany({
        where: { quizId: quiz.id, student: realStudentWhere },
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              group: { select: { name: true } },
            },
          },
        },
        orderBy: { grantedAt: 'desc' },
      });
      res.json({
        grants: grants.map((g) => ({
          id: g.id,
          mode: g.mode,
          note: g.note,
          grantedAt: g.grantedAt.toISOString(),
          consumedAt: g.consumedAt ? g.consumedAt.toISOString() : null,
          student: {
            id: g.student.id,
            fullName: g.student.fullName,
            email: g.student.email,
            groupName: g.student.group?.name ?? null,
          },
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.post(
  '/admin/:id/reattempt',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(quizReattemptSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const body = req.body as z.infer<typeof quizReattemptSchema>;
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: {
            id: true,
            courseId: true,
            scheduledDate: true,
            durationSeconds: true,
          },
        }),
      );

      if (!body.all) {
        const ids = body.studentId ? [body.studentId] : (body.studentIds ?? []);
        for (const studentId of ids) {
          await assertStudentInScope(scope, studentId);
        }
      }

      const attempts = await prisma.quizAttempt.findMany({
        where: {
          quizId: quiz.id,
          isAuthoritative: true,
          student: realStudentWhere,
          ...(body.all
            ? {}
            : {
                studentId: body.studentId ? body.studentId : { in: body.studentIds ?? [] },
              }),
        },
      });
      if (attempts.length === 0) throw new AppError(404, 'No matching attempts found');

      const now = new Date();
      const deadlineAt = new Date(now.getTime() + quiz.durationSeconds * 1000);
      const note = body.note.trim();
      let continued = 0;
      let restarted = 0;
      let skipped = 0;
      const processedStudentIds: string[] = [];

      await prisma.$transaction(async (tx) => {
        for (const attempt of attempts) {
          if (body.mode === 'continue') {
            if (attempt.status !== 'in_progress') {
              skipped += 1;
              continue;
            }
            await tx.quizAttempt.update({
              where: { id: attempt.id },
              data: {
                status: 'in_progress',
                startedAt: now,
                deadlineAt,
                submittedAt: null,
                score: 0,
              },
            });
            await tx.reattemptGrant.create({
              data: {
                studentId: attempt.studentId,
                quizId: quiz.id,
                note,
                mode: 'continue',
                consumedAt: now,
              },
            });
            continued += 1;
            processedStudentIds.push(attempt.studentId);
            continue;
          }

          await tx.studentResponse.deleteMany({ where: { attemptId: attempt.id } });
          await tx.quizAttempt.update({
            where: { id: attempt.id },
            data: {
              status: 'in_progress',
              startedAt: now,
              deadlineAt,
              submittedAt: null,
              score: 0,
              disqualified: false,
              disqualifiedAt: null,
              disqualifiedByAdminId: null,
              disqualifiedNote: null,
            },
          });
          await tx.reattemptGrant.create({
            data: {
              studentId: attempt.studentId,
              quizId: quiz.id,
              note,
              mode: 'restart',
              consumedAt: now,
            },
          });
          restarted += 1;
          processedStudentIds.push(attempt.studentId);
        }
      });

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'quiz.reattempt',
        entityType: 'Quiz',
        entityId: quiz.id,
        metadata: {
          mode: body.mode,
          all: body.all === true,
          note,
          continued,
          restarted,
          skipped,
        },
      });

      invalidateOverallIndividualCache(scope.courseId);
      if (quiz.scheduledDate) scheduleDailyScoreRefresh(quiz.scheduledDate, scope.courseId);

      const uniqueStudentIds = [...new Set(processedStudentIds)];
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
          courseId: scope.courseId,
          ids: [quiz.id, ...uniqueStudentIds],
        },
      );
      for (const studentId of uniqueStudentIds) {
        emitInvalidate(
          { userId: studentId },
          {
            tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
            courseId: scope.courseId,
            ids: [quiz.id],
          },
        );
      }

      res.json({ ok: true, continued, restarted, skipped });
    } catch (err) {
      next(err);
    }
  },
);

const disqualifySchema = z
  .object({
    disqualified: z.boolean(),
    note: z.string().trim().min(1).max(500),
    attemptId: z.string().uuid().optional(),
    attemptIds: z.array(z.string().uuid()).min(1).optional(),
    all: z.literal(true).optional(),
  })
  .refine(
    (value) => Boolean(value.attemptId) || Boolean(value.attemptIds?.length) || value.all === true,
    {
      message: 'Select at least one attempt',
    },
  );

quizzesRouter.post(
  '/admin/:id/disqualify',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(disqualifySchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const body = req.body as z.infer<typeof disqualifySchema>;
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: { id: true, courseId: true, scheduledDate: true },
        }),
      );

      const attempts = await prisma.quizAttempt.findMany({
        where: {
          quizId: quiz.id,
          isAuthoritative: true,
          student: realStudentWhere,
          ...(body.all
            ? {}
            : {
                id: body.attemptId ? body.attemptId : { in: body.attemptIds ?? [] },
              }),
        },
      });
      if (attempts.length === 0) throw new AppError(404, 'No matching attempts found');

      const note = body.note.trim();
      const now = new Date();
      let updatedCount = 0;
      let skipped = 0;
      const studentIds: string[] = [];

      await prisma.$transaction(async (tx) => {
        for (const attempt of attempts) {
          if (attempt.disqualified === body.disqualified) {
            skipped += 1;
            continue;
          }
          await tx.quizAttempt.update({
            where: { id: attempt.id },
            data: body.disqualified
              ? {
                  disqualified: true,
                  disqualifiedAt: now,
                  disqualifiedByAdminId: req.auth!.sub,
                  disqualifiedNote: note,
                }
              : {
                  disqualified: false,
                  disqualifiedAt: null,
                  disqualifiedByAdminId: null,
                  disqualifiedNote: null,
                },
          });
          updatedCount += 1;
          studentIds.push(attempt.studentId);
        }
      });

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: req.auth!.role,
        action: body.disqualified ? 'quiz.attempt.disqualify' : 'quiz.attempt.requalify',
        entityType: 'Quiz',
        entityId: quiz.id,
        metadata: {
          disqualified: body.disqualified,
          note,
          updated: updatedCount,
          skipped,
          all: body.all === true,
          attemptIds: attempts.map((a) => a.id),
        },
      });

      if (quiz.courseId) {
        invalidateOverallIndividualCache(quiz.courseId);
        scheduleDailyScoreRefresh(quiz.scheduledDate, quiz.courseId);
      }

      const uniqueStudentIds = [...new Set(studentIds)];
      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
          courseId: scope.courseId,
          ids: [quiz.id, ...uniqueStudentIds],
        },
      );
      for (const studentId of uniqueStudentIds) {
        emitInvalidate(
          { userId: studentId },
          {
            tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
            courseId: scope.courseId,
            ids: [quiz.id],
          },
        );
      }

      res.json({ ok: true, updated: updatedCount, skipped });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.patch(
  '/admin/:id/attempts/:attemptId/disqualify',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(
    z.object({
      disqualified: z.boolean(),
      note: z.string().trim().min(1).max(500),
    }),
  ),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const body = req.body as { disqualified: boolean; note: string };
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );

      const attempt = await prisma.quizAttempt.findFirst({
        where: {
          id: req.params.attemptId,
          quizId: quiz.id,
          isAuthoritative: true,
          student: realStudentWhere,
        },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');

      const note = body.note.trim();
      const updated = await prisma.quizAttempt.update({
        where: { id: attempt.id },
        data: body.disqualified
          ? {
              disqualified: true,
              disqualifiedAt: new Date(),
              disqualifiedByAdminId: req.auth!.sub,
              disqualifiedNote: note,
            }
          : {
              disqualified: false,
              disqualifiedAt: null,
              disqualifiedByAdminId: null,
              disqualifiedNote: null,
            },
        include: {
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              group: { select: { name: true } },
            },
          },
        },
      });

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: req.auth!.role,
        action: body.disqualified ? 'quiz.attempt.disqualify' : 'quiz.attempt.requalify',
        entityType: 'QuizAttempt',
        entityId: updated.id,
        metadata: {
          quizId: quiz.id,
          studentId: updated.studentId,
          disqualified: body.disqualified,
          note,
        },
      });

      if (quiz.courseId) {
        invalidateOverallIndividualCache(quiz.courseId);
        scheduleDailyScoreRefresh(quiz.scheduledDate, quiz.courseId);
      }

      emitInvalidate(
        { courseId: scope.courseId, userId: updated.studentId },
        {
          tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
          courseId: scope.courseId,
          ids: [quiz.id, updated.studentId],
        },
      );

      res.json({
        attempt: {
          id: updated.id,
          status: updated.status,
          score: updated.score,
          maxScore: updated.maxScore,
          startedAt: updated.startedAt,
          submittedAt: updated.submittedAt,
          disqualified: updated.disqualified,
          disqualifiedAt: updated.disqualifiedAt,
          disqualifiedNote: updated.disqualifiedNote,
          student: {
            id: updated.student.id,
            fullName: updated.student.fullName,
            email: updated.student.email,
            groupName: updated.student.group?.name ?? null,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const deleteAttemptsSchema = z
  .object({
    attemptId: z.string().uuid().optional(),
    attemptIds: z.array(z.string().uuid()).min(1).optional(),
    all: z.literal(true).optional(),
  })
  .refine(
    (value) => Boolean(value.attemptId) || Boolean(value.attemptIds?.length) || value.all === true,
    {
      message: 'Select at least one attempt',
    },
  );

/** Dev-only: wipe attempts (+ grants) so the student appears never to have started. */
quizzesRouter.post(
  '/admin/:id/attempts/delete',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(deleteAttemptsSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      assertDevMode();
      const body = req.body as z.infer<typeof deleteAttemptsSchema>;
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          select: { id: true, courseId: true, scheduledDate: true },
        }),
      );

      const listed = await prisma.quizAttempt.findMany({
        where: {
          quizId: quiz.id,
          isAuthoritative: true,
          student: realStudentWhere,
          ...(body.all
            ? {}
            : {
                id: body.attemptId ? body.attemptId : { in: body.attemptIds ?? [] },
              }),
        },
        select: { id: true, studentId: true },
      });
      if (listed.length === 0) throw new AppError(404, 'No matching attempts found');

      const studentIds = [...new Set(listed.map((a) => a.studentId))];

      const deleted = await prisma.$transaction(async (tx) => {
        const attemptsDeleted = await tx.quizAttempt.deleteMany({
          where: { quizId: quiz.id, studentId: { in: studentIds } },
        });
        const grantsDeleted = await tx.reattemptGrant.deleteMany({
          where: { quizId: quiz.id, studentId: { in: studentIds } },
        });
        return {
          attempts: attemptsDeleted.count,
          grants: grantsDeleted.count,
        };
      });

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: req.auth!.role,
        action: 'quiz.attempt.dev_delete',
        entityType: 'Quiz',
        entityId: quiz.id,
        metadata: {
          all: body.all === true,
          studentIds,
          deleted,
        },
      });

      if (quiz.courseId) {
        invalidateOverallIndividualCache(quiz.courseId);
        scheduleDailyScoreRefresh(quiz.scheduledDate, quiz.courseId);
      }

      emitInvalidate(
        { courseId: scope.courseId },
        {
          tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
          courseId: scope.courseId,
          ids: [quiz.id, ...studentIds],
        },
      );
      for (const studentId of studentIds) {
        emitInvalidate(
          { userId: studentId },
          {
            tags: ['attempts', 'quizzes', 'leaderboards', 'dashboard'],
            courseId: scope.courseId,
            ids: [quiz.id],
          },
        );
      }

      res.json({ ok: true, deleted, studentCount: studentIds.length });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          include: {
            questions: {
              where: { quizId: req.params.id },
              include: { options: true },
              orderBy: { orderIndex: 'asc' },
            },
            _count: { select: { attempts: true, reattemptGrants: true } },
          },
        }),
      );
      res.json({ quiz: withIstWindow(quiz) });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(quizSchema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const found = await prisma.quiz.findFirst({
        where: { id: req.params.id, ...contentWhere(scope) },
      });
      const existing = await assertCourseResource(scope, found);
      const body = req.body as z.infer<typeof quizSchema>;
      const {
        startTime,
        endTime,
        scheduledDate,
        startsAt: startsAtRaw,
        endsAt: endsAtRaw,
        ...rest
      } = body;
      const windowTouched =
        scheduledDate != null ||
        startsAtRaw != null ||
        endsAtRaw != null ||
        startTime != null ||
        endTime != null;
      let startsAt = existing.startsAt;
      let endsAt = existing.endsAt;
      let date = existing.scheduledDate;
      if (windowTouched) {
        const resolved = istWindowFromInput({
          scheduledDate: scheduledDate ?? existing.scheduledDate,
          startTime,
          endTime,
          startsAt: startsAtRaw ?? existing.startsAt,
          endsAt: endsAtRaw ?? existing.endsAt,
        });
        assertQuizWindow(resolved.ymd, resolved.startsAt, resolved.endsAt);
        startsAt = resolved.startsAt;
        endsAt = resolved.endsAt;
        date = resolved.date;
      }
      const quiz = await prisma.quiz.update({
        where: { id: existing.id },
        data: {
          ...rest,
          ...(windowTouched ? { scheduledDate: date, startsAt, endsAt } : {}),
        },
      });
      invalidateOverallIndividualCache(scope.courseId);
      emitQuizChanged({ quizId: quiz.id, courseId: quiz.courseId, status: quiz.status });
      res.json({ quiz: withIstWindow(quiz) });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Quiz id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id, ...contentWhere(scope) },
          include: { _count: { select: { questions: true, attempts: true } } },
        }),
      );
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'quiz.delete',
        entityType: 'Quiz',
        entityId: id,
        metadata: {
          name: quiz.name,
          status: quiz.status,
          questionCount: quiz._count.questions,
          attemptCount: quiz._count.attempts,
        },
      });
      await prisma.$transaction(async (tx) => {
        await tx.studentResponse.deleteMany({ where: { question: { quizId: id } } });
        await tx.quiz.delete({ where: { id } });
      });
      invalidateOverallIndividualCache(scope.courseId);
      emitQuizChanged({ quizId: id, courseId: quiz.courseId, status: quiz.status });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.post(
  '/:id/questions',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(questionSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );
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
          imagePath: normalizeQuestionImagePath(body.imagePath),
          marks: body.marks ?? 1,
          active: body.active ?? true,
          orderIndex: body.orderIndex ?? count,
          options: {
            create: body.options.map((o, i) => ({
              text: o.text,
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
  },
);

quizzesRouter.patch(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(questionSchema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );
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
            ...(body.imagePath !== undefined
              ? { imagePath: normalizeQuestionImagePath(body.imagePath) }
              : {}),
            ...(body.marks ? { marks: body.marks } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
            ...(body.options
              ? {
                  options: {
                    create: body.options.map((o, i) => ({
                      text: o.text,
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
  },
);

quizzesRouter.delete(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );
      const question = await prisma.question.findFirst({
        where: { id: req.params.questionId, quizId: req.params.id },
      });
      if (!question) throw new AppError(404, 'Question not found');
      await prisma.question.delete({ where: { id: question.id } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.post(
  '/upload-image',
  requireAuth,
  requireAdmin,
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Image is required');
      res.json({ path: questionMediaPublicPath(req.file.filename) });
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/:id/questions/sample.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.columns = [
        { header: 'quiz', key: 'quiz', width: 28 },
        { header: 'text', key: 'text', width: 48 },
        { header: 'type', key: 'type', width: 16 },
        { header: 'image', key: 'image', width: 28 },
        { header: 'optionA', key: 'optionA', width: 28 },
        { header: 'optionB', key: 'optionB', width: 28 },
        { header: 'optionC', key: 'optionC', width: 28 },
        { header: 'optionD', key: 'optionD', width: 28 },
        { header: 'correct', key: 'correct', width: 12 },
      ];
      const quizLabel = quiz.name;
      sheet.addRow({
        quiz: quizLabel,
        text: 'What is marketing?',
        type: 'single_mcq',
        image: '',
        optionA: 'Selling only',
        optionB: 'Creating customer value',
        optionC: 'Accounting',
        optionD: 'Hiring',
        correct: 'B',
      });
      sheet.addRow({
        quiz: quizLabel,
        text: 'Which are 4Ps of marketing?',
        type: 'multiple_mcq',
        image: '',
        optionA: 'Product',
        optionB: 'Price',
        optionC: 'Promotion',
        optionD: 'Payroll',
        correct: 'A,B,C',
      });
      sheet.addRow({
        quiz: quizLabel,
        text: 'Identify the chart type shown in the image',
        type: 'single_mcq',
        image: 'sample-chart.png',
        optionA: 'Pie chart',
        optionB: 'Bar chart',
        optionC: 'Scatter plot',
        optionD: 'Radar chart',
        correct: 'B',
      });
      sheet.addRow({
        quiz: quizLabel,
        text: 'Which labels appear in the diagram? (see image)',
        type: 'multiple_mcq',
        image: 'https://example.com/diagram.jpg',
        optionA: 'Inputs',
        optionB: 'Process',
        optionC: 'Outputs',
        optionD: 'Payroll tax',
        correct: 'A,B,C',
      });
      sheet.getRow(1).font = { bold: true };
      const safeName = quiz.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'quiz';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}-questions-sample.xlsx"`,
      );
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.get(
  '/:id/questions/export.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({
          where: { id: req.params.id, ...contentWhere(scope) },
          include: {
            questions: {
              orderBy: { orderIndex: 'asc' },
              include: { options: { orderBy: { orderIndex: 'asc' } } },
            },
          },
        }),
      );
      if (quiz.questions.length === 0) {
        throw new AppError(400, 'No questions to export. Use Sample Excel for an empty template.');
      }
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.columns = [
        { header: 'quiz', key: 'quiz', width: 28 },
        { header: 'text', key: 'text', width: 48 },
        { header: 'type', key: 'type', width: 16 },
        { header: 'image', key: 'image', width: 28 },
        { header: 'optionA', key: 'optionA', width: 28 },
        { header: 'optionB', key: 'optionB', width: 28 },
        { header: 'optionC', key: 'optionC', width: 28 },
        { header: 'optionD', key: 'optionD', width: 28 },
        { header: 'correct', key: 'correct', width: 12 },
      ];
      const letters = ['A', 'B', 'C', 'D'] as const;
      for (const question of quiz.questions) {
        const opts = question.options.slice(0, 4);
        const correct = opts
          .map((option, index) => (option.isCorrect ? letters[index] : null))
          .filter((letter): letter is (typeof letters)[number] => Boolean(letter))
          .join(',');
        sheet.addRow({
          quiz: quiz.name,
          text: question.text,
          type: question.type,
          image: question.imagePath ?? '',
          optionA: opts[0]?.text ?? '',
          optionB: opts[1]?.text ?? '',
          optionC: opts[2]?.text ?? '',
          optionD: opts[3]?.text ?? '',
          correct,
        });
      }
      sheet.getRow(1).font = { bold: true };
      const safeName = quiz.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'quiz';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-questions.xlsx"`);
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

quizzesRouter.post(
  '/:id/import',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  importUpload.single('file'),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const quiz = await assertCourseResource(
        scope,
        await prisma.quiz.findFirst({ where: { id: req.params.id, ...contentWhere(scope) } }),
      );

      let rows: ParsedImportRow[];
      if (req.file) {
        rows = await parseImportFile(req.file);
      } else {
        const parsed = z.array(importRowSchema).safeParse(req.body.questions ?? req.body);
        if (!parsed.success) {
          throw new AppError(
            400,
            'Provide an Excel/CSV file upload or a questions array in the request body. Download Sample Excel for the spreadsheet format.',
          );
        }
        rows = parsed.data.map((row, index) => ({ ...row, sheetRow: index + 1 }));
      }
      if (rows.length === 0) {
        throw new AppError(400, emptyImportMessage('questions'));
      }
      const result = await importQuestionRows({ id: quiz!.id, name: quiz!.name }, rows);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);
