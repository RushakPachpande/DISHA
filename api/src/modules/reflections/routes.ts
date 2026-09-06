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
  fileRequiredMessage,
  formatImportIssue,
  noWorksheetMessage,
} from '../../lib/user-facing-error.js';
import { scheduleDailyScoreRefresh } from '../../lib/daily-score-engine.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireStudent } from '../../middleware/auth.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { gradeReflectionAnswer, reviewStatusLabel } from '../../lib/reflection-grading.js';
import {
  calendarYmd,
  istDisplayDateTime,
  istWindowFromInput,
  istYmd,
  serializeIstWindow,
  withIstWindow,
} from '../../lib/ist-date.js';
import { realStudentWhere } from '../../lib/real-student.js';
import { writeAudit } from '../../lib/audit.js';
import {
  contentWhere,
  requireProgramScope,
  resolveStudentProgramScope,
  scopeQuery,
  type ProgramScope,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import {
  commitReflectionPointsRows,
  parseReflectionPointsFile,
  validateReflectionPointsRows,
  writeReflectionPointsSample,
} from '../../lib/reflection-points-import.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import { emitInvalidate, emitReflectionGraded } from '../../socket/emitter.js';

const MIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_WINDOW_MS = 8 * 60 * 60 * 1000;
const ANSWER_MAX = 4000;
const EXPECTED_MAX = 4000;

const reflectionSchema = z.object({
  title: z.string().trim().min(2).max(160),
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
  status: z.enum(['draft', 'published', 'closed']).optional(),
  evaluationEnabled: z.boolean().optional(),
  maxPoints: z.number().int().min(1).max(1000).optional(),
});

const questionSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  expectedAnswer: z.string().trim().max(EXPECTED_MAX).optional(),
  orderIndex: z.number().int().optional(),
  required: z.boolean().optional(),
});

const submitAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid(),
        text: z.string().max(ANSWER_MAX),
      }),
    )
    .min(1),
});

const reviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNotes: z.string().trim().max(1000).optional(),
});
const bulkReviewSchema = reviewSchema.pick({ decision: true });

const submissionPointsSchema = z.object({
  points: z.number().int().min(0).nullable(),
});

const pointsImportCommitSchema = z.object({
  rows: z.array(
    z.object({
      submissionId: z.string().uuid(),
      points: z.number().int().min(0),
    }),
  ),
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
  const day = calendarYmd(scheduledDate);
  if (!day || istYmd(startsAt) !== day || istYmd(endsAt) !== day) {
    throw new AppError(400, 'Starts at and ends at must fall on the scheduled date');
  }
}

function reflectionWindow(row: { startsAt: Date; endsAt: Date }) {
  const now = new Date();
  if (now < row.startsAt) return 'upcoming' as const;
  if (now <= row.endsAt) return 'live' as const;
  return 'ended' as const;
}

async function markCompleteIfReady(submissionId: string, reflectionId: string) {
  const questions = await prisma.reflectionQuestion.findMany({
    where: { reflectionId },
    select: { id: true },
  });
  const answers = await prisma.reflectionAnswer.findMany({
    where: { submissionId },
    select: { questionId: true },
  });
  const answered = new Set(answers.map((a) => a.questionId));
  if (questions.length === 0 || !questions.every((q) => answered.has(q.id))) return false;
  await prisma.reflectionSubmission.update({
    where: { id: submissionId },
    data: { completedAt: new Date() },
  });
  const reflection = await prisma.reflection.findUnique({
    where: { id: reflectionId },
    select: { scheduledDate: true, courseId: true },
  });
  scheduleDailyScoreRefresh(reflection?.scheduledDate, reflection?.courseId ?? '');
  return true;
}

async function loadReflection(id: string, scope: ProgramScope) {
  const reflection = await prisma.reflection.findFirst({
    where: { id, ...contentWhere(scope) },
  });
  if (!reflection) throw new AppError(404, 'Reflection not found');
  return reflection;
}

function answerTextByQuestionId(answers: { questionId: string; text: string }[]) {
  const map = new Map<string, string>();
  for (const answer of answers) {
    if (map.has(answer.questionId)) {
      throw new AppError(400, 'Duplicate answer for a question');
    }
    map.set(answer.questionId, answer.text);
  }
  return map;
}

function assertReflectionAcceptsAnswers(reflection: {
  status: string;
  startsAt: Date;
  endsAt: Date;
}) {
  if (reflection.status === 'closed' || reflectionWindow(reflection) !== 'live') {
    throw new AppError(400, 'This reflection is not open for responses');
  }
}

async function gradeNewAnswer(input: {
  evaluationEnabled: boolean;
  question: string;
  expectedAnswer: string;
  studentAnswer: string;
}) {
  if (!input.evaluationEnabled) {
    return { matchScore: null, reviewStatus: 'auto_passed' as const, gradedAt: null };
  }
  return gradeReflectionAnswer({
    question: input.question,
    expectedAnswer: input.expectedAnswer,
    studentAnswer: input.studentAnswer,
  });
}

export const reflectionsRouter = Router();

reflectionsRouter.get(
  '/active',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const studentId = req.auth!.sub;
      const scope = await resolveStudentProgramScope(studentId);
      const rows = await prisma.reflection.findMany({
        where: { ...contentWhere(scope), status: { in: ['published', 'closed'] } },
        include: {
          questions: { select: { id: true } },
          submissions: {
            where: { studentId },
            take: 1,
            select: { id: true, submittedAt: true, completedAt: true },
          },
        },
        orderBy: { scheduledDate: 'desc' },
      });
      res.json({
        reflections: rows.map((row) => {
          const submission = row.submissions[0];
          const completed = Boolean(submission?.completedAt);
          return {
            id: row.id,
            title: row.title,
            ...serializeIstWindow(row),
            status: row.status,
            window: reflectionWindow(row),
            questionCount: row.questions.length,
            submitted: completed,
            completed,
            submittedAt: submission?.submittedAt ?? null,
            completedAt: submission?.completedAt ?? null,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.get(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const reflections = await prisma.reflection.findMany({
        where: contentWhere(scope),
        include: {
          _count: {
            select: {
              questions: true,
              submissions: { where: { student: realStudentWhere } },
            },
          },
        },
        orderBy: { scheduledDate: 'desc' },
      });
      res.json({ reflections: reflections.map(withIstWindow) });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(reflectionSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const body = req.body as z.infer<typeof reflectionSchema>;
      const { date, startsAt, endsAt, ymd } = istWindowFromInput(body);
      assertWindow(ymd, startsAt, endsAt);
      const reflection = await prisma.reflection.create({
        data: {
          courseId: scope.courseId,
          title: body.title,
          scheduledDate: date,
          startsAt,
          endsAt,
          status: body.status ?? 'draft',
          evaluationEnabled: body.evaluationEnabled ?? true,
          maxPoints: body.maxPoints ?? 100,
        },
      });
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['reflections', 'dashboard'], courseId: scope.courseId, ids: [reflection.id] },
      );
      res.status(201).json({ reflection: withIstWindow(reflection) });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.get(
  '/admin/:id/responses',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadReflection(req.params.id, scopeQuery(req));
      const reflection = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          submissions: {
            where: { student: realStudentWhere },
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
          maxPoints: reflection.maxPoints,
          questions: reflection.questions,
          submissions: reflection.submissions.map((sub) => ({
            id: sub.id,
            submittedAt: sub.submittedAt,
            completedAt: sub.completedAt,
            points: sub.points,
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

reflectionsRouter.patch(
  '/admin/:id/submissions/:submissionId/points',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(submissionPointsSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const reflectionMeta = await prisma.reflection.findUnique({
        where: { id: reflection.id },
        select: { id: true, maxPoints: true, scheduledDate: true, courseId: true },
      });
      if (!reflectionMeta) throw new AppError(404, 'Reflection not found');

      const submission = await prisma.reflectionSubmission.findFirst({
        where: {
          id: req.params.submissionId,
          reflectionId: reflection.id,
          completedAt: { not: null },
          student: realStudentWhere,
        },
      });
      if (!submission) throw new AppError(404, 'Completed submission not found');

      const body = req.body as z.infer<typeof submissionPointsSchema>;
      if (body.points != null && body.points > reflectionMeta.maxPoints) {
        throw new AppError(400, `Points cannot exceed maximum ${reflectionMeta.maxPoints}`);
      }

      const updated = await prisma.reflectionSubmission.update({
        where: { id: submission.id },
        data: { points: body.points },
      });
      scheduleDailyScoreRefresh(reflectionMeta.scheduledDate, reflectionMeta.courseId!);
      emitInvalidate(
        { courseId: reflectionMeta.courseId, userId: submission.studentId },
        {
          tags: ['reflections', 'leaderboards', 'dashboard'],
          courseId: reflectionMeta.courseId!,
          ids: [submission.id],
        },
      );
      res.json({ submission: updated });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.patch(
  '/admin/:id/answers/:answerId/review',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(reviewSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadReflection(req.params.id, scopeQuery(req));
      const answer = await prisma.reflectionAnswer.findFirst({
        where: { id: req.params.answerId, submission: { reflectionId: req.params.id } },
      });
      if (!answer) throw new AppError(404, 'Answer not found');
      if (answer.reviewStatus !== 'pending_review') {
        throw new AppError(400, 'Only pending answers can be reviewed');
      }
      const body = req.body as z.infer<typeof reviewSchema>;
      const updated = await prisma.reflectionAnswer.update({
        where: { id: answer.id },
        data: {
          reviewStatus: body.decision,
          reviewNotes: body.reviewNotes || null,
          reviewedAt: new Date(),
        },
      });
      const submission = await prisma.reflectionSubmission.findUnique({
        where: { id: answer.submissionId },
        select: { studentId: true, reflection: { select: { courseId: true } } },
      });
      if (submission) {
        emitReflectionGraded({
          submissionId: answer.submissionId,
          studentId: submission.studentId,
          courseId: submission.reflection.courseId,
          status: body.decision,
        });
      }
      res.json({ answer: updated });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/admin/:id/reviews/bulk',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(bulkReviewSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof bulkReviewSchema>;
      const pending = await prisma.reflectionAnswer.findMany({
        where: {
          reviewStatus: 'pending_review',
          submission: { reflectionId: reflection.id },
        },
        select: {
          submissionId: true,
          submission: { select: { studentId: true } },
        },
      });
      const result = await prisma.reflectionAnswer.updateMany({
        where: {
          reviewStatus: 'pending_review',
          submission: { reflectionId: reflection.id },
        },
        data: {
          reviewStatus: body.decision,
          reviewedAt: new Date(),
        },
      });
      const seen = new Set<string>();
      for (const row of pending) {
        if (seen.has(row.submissionId)) continue;
        seen.add(row.submissionId);
        emitReflectionGraded({
          submissionId: row.submissionId,
          studentId: row.submission.studentId,
          courseId: reflection.courseId,
          status: body.decision,
        });
      }
      if (pending.length === 0 && reflection.courseId) {
        emitInvalidate(
          { courseId: reflection.courseId },
          {
            tags: ['reflections', 'dashboard'],
            courseId: reflection.courseId,
            ids: [reflection.id],
          },
        );
      }
      res.json({ updated: result.count });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.get(
  '/admin/:id/export',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadReflection(req.params.id, scopeQuery(req));
      const reflection = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          submissions: {
            where: { student: realStudentWhere },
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
        const answersByQuestion = Object.fromEntries(sub.answers.map((a) => [a.questionId, a]));
        const row: Record<string, unknown> = {
          Student: sub.student.fullName ?? '',
          Email: sub.student.email,
          Reflection: reflection.title,
          Points: sub.points ?? '',
          Phone: sub.student.phone,
          SubmittedAt: istDisplayDateTime(sub.submittedAt),
          CompletedAt: sub.completedAt ? istDisplayDateTime(sub.completedAt) : '',
        };
        reflection.questions.forEach((q, i) => {
          const answer = answersByQuestion[q.id];
          row[`Q${i + 1} Answer`] = answer?.text ?? '';
          row[`Q${i + 1} Match%`] = answer?.matchScore != null ? Math.round(answer.matchScore) : '';
          row[`Q${i + 1} Status`] = answer ? reviewStatusLabel(answer.reviewStatus) : '';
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
  },
);

reflectionsRouter.get(
  '/admin/:id/points/sample.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scoped = await loadReflection(req.params.id, scopeQuery(req));
      const reflection = await prisma.reflection.findUnique({
        where: { id: scoped.id },
        select: { title: true, maxPoints: true },
      });
      if (!reflection) throw new AppError(404, 'Reflection not found');
      const workbook = await writeReflectionPointsSample(reflection);
      const safe = reflection.title.replace(/[^\w.-]+/g, '_').slice(0, 40);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safe}-points-template.xlsx"`);
      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/admin/:id/points/import/validate',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  importUpload.single('file'),
  async (req: ScopedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError(400, fileRequiredMessage('Excel or CSV'));
      await loadReflection(req.params.id, scopeQuery(req));
      const parsed = await parseReflectionPointsFile(req.file);
      if (parsed.length === 0) throw new AppError(400, 'No data rows found in the file');
      const { valid, errors, reflection } = await validateReflectionPointsRows(
        req.params.id,
        parsed,
      );
      res.json({
        reflection: {
          id: reflection.id,
          title: reflection.title,
          maxPoints: reflection.maxPoints,
        },
        validCount: valid.length,
        errorCount: errors.length,
        valid,
        errors,
      });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/admin/:id/points/import/commit',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(pointsImportCommitSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const reflectionMeta = await prisma.reflection.findUnique({
        where: { id: reflection.id },
        select: { id: true, scheduledDate: true, courseId: true },
      });
      if (!reflectionMeta) throw new AppError(404, 'Reflection not found');
      const body = req.body as z.infer<typeof pointsImportCommitSchema>;
      const updated = await commitReflectionPointsRows(reflectionMeta.id, body.rows);
      scheduleDailyScoreRefresh(reflectionMeta.scheduledDate, reflectionMeta.courseId!);
      emitInvalidate(
        { courseId: reflectionMeta.courseId },
        {
          tags: ['reflections', 'leaderboards', 'dashboard'],
          courseId: reflectionMeta.courseId!,
          ids: [reflectionMeta.id],
        },
      );
      res.json({ updated });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.get('/:id', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (
      req.auth?.role === 'admin' ||
      req.auth?.role === 'super_admin' ||
      req.auth?.role === 'chairman'
    ) {
      const reflection = await prisma.reflection.findUnique({
        where: { id: req.params.id },
        include: { questions: { orderBy: { orderIndex: 'asc' } } },
      });
      if (!reflection) throw new AppError(404, 'Reflection not found');
      const count = await prisma.reflectionSubmission.count({
        where: { reflectionId: reflection.id, student: realStudentWhere },
      });
      res.json({
        reflection: withIstWindow({
          ...reflection,
          _count: { questions: reflection.questions.length, submissions: count },
        }),
      });
      return;
    }

    if (req.auth?.role !== 'student') throw new AppError(403, 'Forbidden');
    const studentId = req.auth.sub;
    const scope = await resolveStudentProgramScope(studentId);
    const reflection = await prisma.reflection.findFirst({
      where: { id: req.params.id, ...contentWhere(scope) },
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    if (!reflection) throw new AppError(404, 'Reflection not found');
    if (reflection.status === 'draft') throw new AppError(404, 'Reflection not found');

    const submission = await prisma.reflectionSubmission.findUnique({
      where: { reflectionId_studentId: { reflectionId: reflection.id, studentId } },
      include: { answers: true },
    });
    const window = reflectionWindow(reflection);
    const canViewQuestions = Boolean(submission) || window === 'live';
    const answersByQuestion = new Map(
      (submission?.answers ?? []).map((a) => [a.questionId, a.text]),
    );
    const answeredQuestionIds = [...answersByQuestion.keys()];
    const completed = Boolean(submission?.completedAt);
    res.json({
      reflection: {
        id: reflection.id,
        title: reflection.title,
        ...serializeIstWindow(reflection),
        status: reflection.status,
        window,
        submitted: completed,
        completed,
        submittedAt: submission?.submittedAt ?? null,
        completedAt: submission?.completedAt ?? null,
        answeredQuestionIds,
        questions: canViewQuestions
          ? reflection.questions.map((q) => ({
              id: q.id,
              text: q.text,
              orderIndex: q.orderIndex,
              required: q.required,
              answer: answersByQuestion.get(q.id) ?? '',
              submitted: answersByQuestion.has(q.id),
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
  requireProgramScope(),
  validateBody(reflectionSchema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const existing = await prisma.reflection.findFirst({
        where: { id: req.params.id, ...contentWhere(scopeQuery(req)) },
        include: { questions: true, _count: { select: { questions: true } } },
      });
      if (!existing) throw new AppError(404, 'Reflection not found');
      const body = req.body as z.infer<typeof reflectionSchema>;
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
        assertWindow(resolved.ymd, resolved.startsAt, resolved.endsAt);
        startsAt = resolved.startsAt;
        endsAt = resolved.endsAt;
        date = resolved.date;
      }
      if (body.status === 'published') {
        if (existing._count.questions < 1) {
          throw new AppError(400, 'Add at least one question before publishing');
        }
        const evaluationOn = body.evaluationEnabled ?? existing.evaluationEnabled;
        if (evaluationOn) {
          const missingExpected = existing.questions.some((q) => !q.expectedAnswer.trim());
          if (missingExpected) {
            throw new AppError(400, 'Add an expected answer for every question before publishing');
          }
        }
      }
      const reflection = await prisma.reflection.update({
        where: { id: existing.id },
        data: {
          ...rest,
          ...(windowTouched ? { scheduledDate: date, startsAt, endsAt } : {}),
        },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: {
            select: { questions: true, submissions: { where: { student: realStudentWhere } } },
          },
        },
      });
      emitInvalidate(
        { courseId: reflection.courseId },
        {
          tags: ['reflections', 'dashboard'],
          courseId: reflection.courseId!,
          ids: [reflection.id],
        },
      );
      res.json({ reflection: withIstWindow(reflection) });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const id = req.params.id;
      if (!id) throw new AppError(400, 'Reflection id is required');
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const reflection = await loadReflection(id, scopeQuery(req));
      const [questionCount, submissionCount] = await Promise.all([
        prisma.reflectionQuestion.count({ where: { reflectionId: id } }),
        prisma.reflectionSubmission.count({ where: { reflectionId: id } }),
      ]);
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'reflection.delete',
        entityType: 'Reflection',
        entityId: id,
        metadata: {
          title: reflection.title,
          status: reflection.status,
          questionCount,
          submissionCount,
        },
      });
      const courseId = reflection.courseId;
      await prisma.reflection.delete({ where: { id } });
      if (courseId) {
        emitInvalidate(
          { courseId },
          { tags: ['reflections', 'dashboard', 'leaderboards'], courseId, ids: [id] },
        );
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/:id/questions',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(questionSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof questionSchema>;
      const count = await prisma.reflectionQuestion.count({
        where: { reflectionId: reflection.id },
      });
      const question = await prisma.reflectionQuestion.create({
        data: {
          reflectionId: reflection.id,
          text: body.text,
          expectedAnswer: body.expectedAnswer ?? '',
          required: body.required ?? true,
          orderIndex: body.orderIndex ?? count,
        },
      });
      if (reflection.courseId) {
        emitInvalidate(
          { courseId: reflection.courseId },
          {
            tags: ['reflections', 'dashboard'],
            courseId: reflection.courseId,
            ids: [reflection.id],
          },
        );
      }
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
          ...(body.expectedAnswer != null ? { expectedAnswer: body.expectedAnswer } : {}),
          ...(body.required != null ? { required: body.required } : {}),
          ...(body.orderIndex != null ? { orderIndex: body.orderIndex } : {}),
        },
      });
      const reflection = await prisma.reflection.findFirst({
        where: { id: req.params.id },
        select: { courseId: true, id: true },
      });
      if (reflection?.courseId) {
        emitInvalidate(
          { courseId: reflection.courseId },
          {
            tags: ['reflections', 'dashboard'],
            courseId: reflection.courseId,
            ids: [reflection.id],
          },
        );
      }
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
      const reflection = await prisma.reflection.findFirst({
        where: { id: req.params.id },
        select: { courseId: true, id: true },
      });
      await prisma.reflectionQuestion.delete({ where: { id: question.id } });
      if (reflection?.courseId) {
        emitInvalidate(
          { courseId: reflection.courseId },
          {
            tags: ['reflections', 'dashboard'],
            courseId: reflection.courseId,
            ids: [reflection.id],
          },
        );
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  },
);

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string')
    return value.text.trim();
  return String(value).trim();
}

function headerKey(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '');
}

async function parseReflectionImportFile(file: Express.Multer.File) {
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
  const alias: Record<string, 'text' | 'expectedAnswer'> = {
    text: 'text',
    question: 'text',
    expectedanswer: 'expectedAnswer',
    expected: 'expectedAnswer',
    answer: 'expectedAnswer',
  };
  const rows: { text: string; expectedAnswer: string; sheetRow: number }[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let text = '';
    let expectedAnswer = '';
    row.eachCell((cell, col) => {
      const key = alias[headers[col] ?? ''];
      if (key === 'text') text = cellText(cell.value);
      if (key === 'expectedAnswer') expectedAnswer = cellText(cell.value);
    });
    if (!text) return;
    rows.push({ text, expectedAnswer, sheetRow: rowNumber });
  });
  return rows;
}

reflectionsRouter.get(
  '/:id/questions/sample.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.columns = [
        { header: 'text', key: 'text', width: 48 },
        { header: 'expectedAnswer', key: 'expectedAnswer', width: 48 },
      ];
      sheet.addRow({
        text: "What did you learn from today's session?",
        expectedAnswer: 'A specific takeaway tied to the session topic',
      });
      sheet.getRow(1).font = { bold: true };
      const safeName = reflection.title.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'reflection';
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

reflectionsRouter.get(
  '/:id/questions/export.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      const questions = await prisma.reflectionQuestion.findMany({
        where: { reflectionId: reflection.id },
        orderBy: { orderIndex: 'asc' },
      });
      if (questions.length === 0) {
        throw new AppError(400, 'No questions to export. Use Sample Excel for an empty template.');
      }
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.columns = [
        { header: 'text', key: 'text', width: 48 },
        { header: 'expectedAnswer', key: 'expectedAnswer', width: 48 },
      ];
      for (const question of questions) {
        sheet.addRow({
          text: question.text,
          expectedAnswer: question.expectedAnswer ?? '',
        });
      }
      sheet.getRow(1).font = { bold: true };
      const safeName = reflection.title.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'reflection';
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

reflectionsRouter.post(
  '/:id/import',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  importUpload.single('file'),
  async (req: ScopedRequest, res, next) => {
    try {
      const reflection = await loadReflection(req.params.id, scopeQuery(req));
      if (!req.file) throw new AppError(400, fileRequiredMessage('Excel or CSV'));
      const rows = await parseReflectionImportFile(req.file);
      if (rows.length === 0) throw new AppError(400, emptyImportMessage('questions'));
      let order = await prisma.reflectionQuestion.count({ where: { reflectionId: reflection.id } });
      let created = 0;
      const issues: string[] = [];
      for (const row of rows) {
        const parsed = questionSchema.safeParse({
          text: row.text,
          expectedAnswer: row.expectedAnswer,
        });
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const field = issue?.path?.[0] != null ? String(issue.path[0]) : undefined;
          const column =
            field === 'expectedAnswer' ? 'expectedAnswer' : field === 'text' ? 'text' : field;
          issues.push(
            formatImportIssue({
              sheetRow: row.sheetRow,
              column,
              problem: issue?.message ?? 'This row is invalid',
              expected:
                'Provide question text; expectedAnswer is optional but recommended for grading',
            }),
          );
          continue;
        }
        await prisma.reflectionQuestion.create({
          data: {
            reflectionId: reflection.id,
            text: parsed.data.text,
            expectedAnswer: parsed.data.expectedAnswer ?? '',
            required: true,
            orderIndex: order,
          },
        });
        order += 1;
        created += 1;
      }
      res.json({ created, issues });
    } catch (err) {
      next(err);
    }
  },
);

reflectionsRouter.post(
  '/:id/questions/:questionId/answer',
  requireAuth,
  requireStudent,
  async (_req, res) => {
    res.status(410).json({ error: 'Submit all answers together on the last question' });
  },
);

reflectionsRouter.post(
  '/:id/submit',
  requireAuth,
  requireStudent,
  validateBody(submitAnswersSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const studentId = req.auth!.sub;
      const scope = await resolveStudentProgramScope(studentId);
      const reflection = await prisma.reflection.findFirst({
        where: { id: req.params.id, ...contentWhere(scope) },
        include: { questions: { orderBy: { orderIndex: 'asc' } } },
      });
      if (!reflection || reflection.status === 'draft')
        throw new AppError(404, 'Reflection not found');
      assertReflectionAcceptsAnswers(reflection);
      if (reflection.questions.length === 0) {
        throw new AppError(400, 'No questions are available');
      }

      const submitted = answerTextByQuestionId(
        (req.body as z.infer<typeof submitAnswersSchema>).answers,
      );
      for (const question of reflection.questions) {
        if (!submitted.has(question.id)) {
          throw new AppError(400, 'Answer every question before submitting');
        }
        const text = submitted.get(question.id)?.trim() ?? '';
        if (question.required && !text) {
          throw new AppError(400, 'Answer this required question');
        }
      }

      const existing = await prisma.reflectionSubmission.findUnique({
        where: { reflectionId_studentId: { reflectionId: reflection.id, studentId } },
        include: { answers: true },
      });
      if (existing?.completedAt) {
        throw new AppError(409, 'You have already completed this reflection');
      }
      const alreadyAnswered = new Set((existing?.answers ?? []).map((a) => a.questionId));
      const pending = reflection.questions.filter((q) => !alreadyAnswered.has(q.id));
      const graded = await Promise.all(
        pending.map(async (question) => {
          const text = submitted.get(question.id)?.trim() ?? '';
          const grade = await gradeNewAnswer({
            evaluationEnabled: reflection.evaluationEnabled,
            question: question.text,
            expectedAnswer: question.expectedAnswer,
            studentAnswer: text,
          });
          return { questionId: question.id, text, grade };
        }),
      );

      const submissionId = await prisma.$transaction(async (tx) => {
        const submission = await tx.reflectionSubmission.upsert({
          where: { reflectionId_studentId: { reflectionId: reflection.id, studentId } },
          create: { reflectionId: reflection.id, studentId },
          update: {},
        });
        if (submission.completedAt) {
          throw new AppError(409, 'You have already completed this reflection');
        }
        if (graded.length > 0) {
          await tx.reflectionAnswer.createMany({
            data: graded.map((row) => ({
              submissionId: submission.id,
              questionId: row.questionId,
              text: row.text,
              matchScore: row.grade.matchScore,
              reviewStatus: row.grade.reviewStatus,
              gradedAt: row.grade.gradedAt,
            })),
            skipDuplicates: true,
          });
        }
        return submission.id;
      });
      const completed = await markCompleteIfReady(submissionId, reflection.id);
      if (completed && reflection.courseId) {
        emitInvalidate(
          { courseId: reflection.courseId, userId: studentId },
          {
            tags: ['reflections', 'dashboard', 'leaderboards'],
            courseId: reflection.courseId,
            ids: [reflection.id, submissionId],
          },
        );
      }
      res.status(201).json({ completed });
    } catch (err) {
      next(err);
    }
  },
);
