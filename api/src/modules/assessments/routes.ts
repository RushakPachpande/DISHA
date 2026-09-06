import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  emptyImportMessage,
  excelOrCsvRejectedMessage,
  fileRequiredMessage,
  formatImportIssue,
  missingImportColumnsMessage,
  noWorksheetMessage,
  summarizeImportFailure,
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
import { writeAudit } from '../../lib/audit.js';
import {
  confirmAdminPasswordSchema,
  verifyActingAdminPassword,
} from '../../lib/verify-admin-password.js';
import {
  calendarYmd,
  istDisplayDateTime,
  istWindowFromInput,
  istYmd,
  serializeIstWindow,
  withIstWindow,
} from '../../lib/ist-date.js';
import { realStudentWhere } from '../../lib/real-student.js';
import {
  contentWhere,
  requireProgramScope,
  resolveStudentProgramScope,
  scopeQuery,
  type ProgramScope,
  type ScopedRequest,
} from '../../lib/program-scope.js';
import { emitInvalidate } from '../../socket/emitter.js';
import {
  expireAssessmentIfNeeded,
  finalizeAssessmentAttempt,
  isAttemptComplete,
  presentAssessmentAttempt,
  saveAssessmentResponse,
} from '../../lib/assessment-lifecycle.js';

const MIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_WINDOW_MS = 8 * 60 * 60 * 1000;
const SET_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'] as const;

const assessmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  type: z.enum(['enneagram']).optional(),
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
  resultVisible: z.boolean().optional(),
  allowPrevious: z.boolean().optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});

const questionSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  setKey: z.string().trim().min(1).max(24),
  questionNo: z.number().int().min(1).max(9),
  orderIndex: z.number().int().optional(),
  active: z.boolean().optional(),
});

const responseSchema = z.object({
  answeredYes: z.boolean(),
});

const resetSchema = z
  .object({
    mode: z.enum(['continue', 'restart']),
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

const bulkDeleteSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ ids: z.array(z.string().uuid()).min(1) }),
]);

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

function assessmentWindow(row: { startsAt: Date; endsAt: Date }) {
  const now = new Date();
  if (now < row.startsAt) return 'upcoming' as const;
  if (now <= row.endsAt) return 'live' as const;
  return 'ended' as const;
}

function dimensionFromQuestionNo(questionNo: number) {
  if (questionNo < 1 || questionNo > 9) {
    throw new AppError(400, 'No. must be 1–9');
  }
  return String(questionNo);
}

function presentQuestion<T extends { dimensionKey: string }>(row: T) {
  const { dimensionKey: _dimensionKey, ...rest } = row;
  return rest;
}

function normalizeSetKey(setKey: string, dimensionKey: string) {
  const trimmed = setKey.trim();
  if (trimmed) {
    const upper = trimmed.toUpperCase().startsWith('SET')
      ? trimmed.toUpperCase()
      : `SET ${trimmed.toUpperCase()}`;
    return upper.replace(/\s+/g, ' ');
  }
  const roman = SET_ROMAN[Number(dimensionKey) - 1] ?? dimensionKey;
  return `SET ${roman}`;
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
    .replace(/[\s_.]+/g, '');
}

async function loadAttemptForStudent(attemptId: string, studentId: string) {
  const scope = await resolveStudentProgramScope(studentId);
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      assessment: true,
      responses: true,
      student: { select: { fullName: true, email: true } },
    },
  });
  if (!attempt || attempt.studentId !== studentId) throw new AppError(404, 'Attempt not found');
  if (attempt.assessment.courseId !== scope.courseId) {
    throw new AppError(404, 'Attempt not found');
  }
  return attempt;
}

async function loadAssessment(id: string, scope: ProgramScope) {
  const assessment = await prisma.assessment.findFirst({
    where: { id, ...contentWhere(scope) },
  });
  if (!assessment) throw new AppError(404, 'Assessment not found');
  return assessment;
}

async function activeQuestions(assessmentId: string) {
  return prisma.assessmentQuestion.findMany({
    where: { assessmentId, active: true },
    orderBy: [{ orderIndex: 'asc' }, { setKey: 'asc' }, { questionNo: 'asc' }],
  });
}

export const assessmentsRouter = Router();

assessmentsRouter.get(
  '/active',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const studentId = req.auth!.sub;
      const scope = await resolveStudentProgramScope(studentId);
      const attendanceMarkedToday = await hasTodayAttendanceMarked(studentId);
      const rows = await prisma.assessment.findMany({
        where: { ...contentWhere(scope), status: { in: ['published', 'closed'] } },
        include: {
          attempts: {
            where: { studentId },
            take: 1,
            include: { responses: { select: { questionId: true, answeredYes: true } } },
          },
          questions: { where: { active: true }, select: { id: true } },
          _count: { select: { questions: { where: { active: true } } } },
        },
        orderBy: { scheduledDate: 'desc' },
      });
      res.json({
        attendanceMarkedToday,
        assessments: rows
          .filter((row) => row.status === 'published' || row.attempts[0])
          .map((row) => ({
            id: row.id,
            name: row.name,
            type: row.type,
            ...serializeIstWindow(row),
            durationSeconds: row.durationSeconds,
            requireAttendance: row.requireAttendance,
            resultVisible: row.resultVisible,
            allowPrevious: row.allowPrevious,
            window: assessmentWindow(row),
            questionCount: row._count.questions,
            attempt: row.attempts[0]
              ? {
                  id: row.attempts[0].id,
                  status: row.attempts[0].status,
                  submittedAt: row.attempts[0].submittedAt,
                  complete:
                    row.attempts[0].status !== 'in_progress' &&
                    isAttemptComplete(row.questions, row.attempts[0].responses),
                }
              : null,
          })),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/attempts/:attemptId',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const current = await expireAssessmentIfNeeded(req.params.attemptId);
      if (!current) throw new AppError(404, 'Attempt not found');
      const attempt = await loadAttemptForStudent(current.id, req.auth!.sub);
      const questions = await activeQuestions(attempt.assessmentId);
      const submitted = attempt.status !== 'in_progress';
      res.json({
        attempt: presentAssessmentAttempt(attempt, questions, {
          includeResult: submitted && attempt.assessment.resultVisible,
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.put(
  '/attempts/:attemptId/responses/:questionId',
  requireAuth,
  requireStudent,
  validateBody(responseSchema),
  async (req: AuthedRequest, res, next) => {
    try {
      const attempt = await loadAttemptForStudent(req.params.attemptId, req.auth!.sub);
      const body = req.body as z.infer<typeof responseSchema>;
      const response = await saveAssessmentResponse(
        attempt.id,
        req.params.questionId,
        body.answeredYes,
      );
      res.json({ response });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/attempts/:attemptId/submit',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const attempt = await loadAttemptForStudent(req.params.attemptId, req.auth!.sub);
      const current = await expireAssessmentIfNeeded(attempt.id);
      if (!current) throw new AppError(404, 'Attempt not found');
      if (current.status === 'in_progress') {
        const questions = await activeQuestions(current.assessmentId);
        if (
          !isAttemptComplete(
            questions,
            (await loadAttemptForStudent(current.id, req.auth!.sub)).responses,
          )
        ) {
          throw new AppError(400, 'Answer every statement before submitting.');
        }
        await finalizeAssessmentAttempt(current.id, false);
      }
      const fresh = await loadAttemptForStudent(attempt.id, req.auth!.sub);
      const questions = await activeQuestions(fresh.assessmentId);
      res.json({
        attempt: presentAssessmentAttempt(fresh, questions, {
          includeResult: fresh.assessment.resultVisible,
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/',
  requireAuth,
  requireAdminOrChairman,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const rows = await prisma.assessment.findMany({
        where: contentWhere(scope),
        include: {
          _count: {
            select: {
              questions: true,
              attempts: { where: { student: realStudentWhere } },
            },
          },
        },
        orderBy: { scheduledDate: 'desc' },
      });
      res.json({ assessments: rows.map(withIstWindow) });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(assessmentSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const body = req.body as z.infer<typeof assessmentSchema>;
      const { date, startsAt, endsAt, ymd } = istWindowFromInput(body);
      assertWindow(ymd, startsAt, endsAt);
      const assessment = await prisma.assessment.create({
        data: {
          courseId: scope.courseId,
          name: body.name,
          type: body.type ?? 'enneagram',
          scheduledDate: date,
          startsAt,
          endsAt,
          durationSeconds: body.durationSeconds,
          requireAttendance: body.requireAttendance ?? false,
          resultVisible: body.resultVisible ?? true,
          allowPrevious: body.allowPrevious ?? false,
          status: body.status ?? 'draft',
        },
      });
      emitInvalidate(
        { courseId: scope.courseId },
        { tags: ['assessments', 'dashboard'], courseId: scope.courseId, ids: [assessment.id] },
      );
      res.status(201).json({ assessment: withIstWindow(assessment) });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/:id/questions/sample.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadAssessment(req.params.id, scopeQuery(req));
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.addRow(['Set', 'No.', 'Statement']);
      sheet.addRow(['SET I', 1, 'I put a lot of efforts into correcting my faults.']);
      const buffer = await workbook.xlsx.writeBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="assessment-questions-sample.xlsx"',
      );
      Readable.from(Buffer.from(buffer)).pipe(res);
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/:id/questions/export.xlsx',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const assessment = await loadAssessment(req.params.id, scopeQuery(req));
      const questions = await prisma.assessmentQuestion.findMany({
        where: { assessmentId: assessment.id },
        orderBy: { orderIndex: 'asc' },
      });
      if (questions.length === 0) {
        throw new AppError(
          400,
          'No questions to export. Use Sample template for an empty template.',
        );
      }
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Questions');
      sheet.addRow(['Set', 'No.', 'Statement']);
      for (const question of questions) {
        sheet.addRow([question.setKey, question.questionNo, question.text]);
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const safeName = assessment.name.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'assessment';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-questions.xlsx"`);
      Readable.from(Buffer.from(buffer)).pipe(res);
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/:id/import',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  importUpload.single('file'),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const assessment = await loadAssessment(req.params.id, scopeQuery(req));
      if (!req.file?.buffer) throw new AppError(400, fileRequiredMessage('Excel or CSV'));
      const workbook = new ExcelJS.Workbook();
      if (req.file.originalname.toLowerCase().endsWith('.csv')) {
        await workbook.csv.read(Readable.from(req.file.buffer));
      } else {
        await workbook.xlsx.load(req.file.buffer as unknown as ArrayBuffer);
      }
      const sheet = workbook.worksheets[0];
      if (!sheet) throw new AppError(400, noWorksheetMessage());
      const header = (sheet.getRow(1).values as unknown[])
        .slice(1)
        .map((value) => headerKey(cellText(value)));
      const col = (name: string) => header.findIndex((key) => key === name);
      const setIdx = col('set');
      const noIdx = ['no', 'questionno', 'questionnumber'].map(col).find((idx) => idx >= 0) ?? -1;
      const textIdx = col('statement') >= 0 ? col('statement') : col('text');
      if (setIdx < 0 || noIdx < 0 || textIdx < 0) {
        throw new AppError(400, missingImportColumnsMessage(['Set', 'No.', 'Statement']));
      }
      const existing = await prisma.assessmentQuestion.count({
        where: { assessmentId: assessment.id },
      });
      const rows: {
        text: string;
        setKey: string;
        questionNo: number;
        dimensionKey: string;
        orderIndex: number;
      }[] = [];
      const issues: string[] = [];
      sheet.eachRow((row, index) => {
        if (index === 1) return;
        const values = (row.values as unknown[]).slice(1);
        const text = cellText(values[textIdx]);
        const setKeyRaw = cellText(values[setIdx]);
        const noRaw = cellText(values[noIdx]);
        if (!text && !setKeyRaw && !noRaw) return;
        if (!text) {
          issues.push(
            formatImportIssue({
              sheetRow: index,
              column: 'Statement',
              problem: 'statement text is missing',
              expected: 'Enter the full statement text for this row',
            }),
          );
          return;
        }
        const questionNo = Number.parseInt(noRaw, 10);
        if (!Number.isFinite(questionNo)) {
          issues.push(
            formatImportIssue({
              sheetRow: index,
              column: 'No.',
              value: noRaw,
              problem: 'must be a whole number from 1 to 9',
              expected: 'Use 1–9 (dimension number for this statement)',
              example: '3',
            }),
          );
          return;
        }
        if (questionNo < 1 || questionNo > 9) {
          issues.push(
            formatImportIssue({
              sheetRow: index,
              column: 'No.',
              value: String(questionNo),
              problem: 'is outside the allowed range',
              expected: 'No. must be an integer from 1 to 9',
            }),
          );
          return;
        }
        const dimensionKey = String(questionNo);
        rows.push({
          text,
          setKey: normalizeSetKey(setKeyRaw, dimensionKey),
          questionNo,
          dimensionKey,
          orderIndex: existing + rows.length,
        });
      });
      if (issues.length > 0) {
        throw new AppError(400, summarizeImportFailure(issues.length), 'IMPORT_VALIDATION_FAILED', {
          issues,
        });
      }
      if (rows.length === 0) throw new AppError(400, emptyImportMessage('statements'));
      await prisma.assessmentQuestion.createMany({
        data: rows.map((row) => ({ ...row, assessmentId: assessment.id })),
      });
      res.json({ imported: rows.length });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/:id/results',
  requireAuth,
  requireAdminOrChairman,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      await loadAssessment(req.params.id, scope);
      const assessment = await prisma.assessment.findUnique({
        where: { id: req.params.id },
        include: {
          questions: { where: { active: true }, orderBy: { orderIndex: 'asc' } },
          attempts: {
            where: { student: realStudentWhere },
            include: {
              student: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  group: { select: { name: true } },
                },
              },
              responses: true,
            },
            orderBy: { submittedAt: 'desc' },
          },
        },
      });
      if (!assessment) throw new AppError(404, 'Assessment not found');
      res.json({
        assessment: withIstWindow({
          id: assessment.id,
          name: assessment.name,
          type: assessment.type,
          status: assessment.status,
          scheduledDate: assessment.scheduledDate,
          startsAt: assessment.startsAt,
          endsAt: assessment.endsAt,
          durationSeconds: assessment.durationSeconds,
          requireAttendance: assessment.requireAttendance,
          resultVisible: assessment.resultVisible,
          allowPrevious: assessment.allowPrevious,
          questionCount: assessment.questions.length,
        }),
        attempts: assessment.attempts.map((attempt) => {
          const answeredAll = isAttemptComplete(assessment.questions, attempt.responses);
          const complete = answeredAll && attempt.status !== 'in_progress';
          return {
            id: attempt.id,
            status: attempt.status,
            complete,
            startedAt: attempt.startedAt,
            submittedAt: attempt.submittedAt,
            student: {
              id: attempt.student.id,
              fullName: attempt.student.fullName,
              email: attempt.student.email,
              groupName: attempt.student.group?.name ?? null,
            },
            answeredCount: attempt.responses.filter((row) => row.answeredYes != null).length,
            result: complete ? attempt.resultJson : null,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get(
  '/:id/attempts/:attemptId',
  requireAuth,
  requireAdminOrChairman,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      await loadAssessment(req.params.id, scope);
      const attempt = await prisma.assessmentAttempt.findFirst({
        where: { id: req.params.attemptId, assessmentId: req.params.id },
        include: {
          assessment: true,
          responses: true,
          student: { select: { fullName: true, email: true } },
        },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');
      const current = await expireAssessmentIfNeeded(attempt.id);
      const fresh = current
        ? await prisma.assessmentAttempt.findUniqueOrThrow({
            where: { id: attempt.id },
            include: {
              assessment: true,
              responses: true,
              student: { select: { fullName: true, email: true } },
            },
          })
        : attempt;
      const questions = await activeQuestions(fresh.assessmentId);
      res.json({
        attempt: presentAssessmentAttempt(fresh, questions, {
          includeResult: fresh.status !== 'in_progress',
        }),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.delete(
  '/:id/attempts/:attemptId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      await loadAssessment(req.params.id, scopeQuery(req));
      const attempt = await prisma.assessmentAttempt.findFirst({
        where: {
          id: req.params.attemptId,
          assessmentId: req.params.id,
          student: realStudentWhere,
        },
        include: {
          assessment: { select: { id: true, name: true } },
          student: { select: { id: true, fullName: true, email: true } },
          _count: { select: { responses: true } },
        },
      });
      if (!attempt) throw new AppError(404, 'Attempt not found');

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'assessment.attempt.delete',
        entityType: 'AssessmentAttempt',
        entityId: attempt.id,
        metadata: {
          assessmentId: attempt.assessment.id,
          assessmentName: attempt.assessment.name,
          studentId: attempt.student.id,
          studentName: attempt.student.fullName,
          studentEmail: attempt.student.email,
          status: attempt.status,
          responseCount: attempt._count.responses,
        },
      });
      await prisma.assessmentAttempt.delete({ where: { id: attempt.id } });
      emitInvalidate(
        {
          courseId: scopeQuery(req).courseId,
          userId: attempt.student.id,
        },
        {
          tags: ['assessments', 'attempts', 'dashboard'],
          courseId: scopeQuery(req).courseId,
          ids: [attempt.assessment.id, attempt.id],
        },
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/:id/start',
  requireAuth,
  requireStudent,
  async (req: AuthedRequest, res, next) => {
    try {
      const scope = await resolveStudentProgramScope(req.auth!.sub);
      const assessment = await prisma.assessment.findFirst({
        where: { id: req.params.id, ...contentWhere(scope) },
      });
      if (!assessment || assessment.status === 'draft')
        throw new AppError(404, 'Assessment not found');
      const now = new Date();
      if (now < assessment.startsAt) {
        throw new AppError(
          400,
          `This assessment will start at ${istDisplayDateTime(assessment.startsAt)}`,
          'NOT_STARTED',
        );
      }

      const existing = await prisma.assessmentAttempt.findUnique({
        where: {
          studentId_assessmentId: { studentId: req.auth!.sub, assessmentId: assessment.id },
        },
      });
      if (existing) {
        const current = await expireAssessmentIfNeeded(existing.id);
        if (current && current.status === 'in_progress') {
          const attempt = await loadAttemptForStudent(current.id, req.auth!.sub);
          const questions = await activeQuestions(assessment.id);
          return res.json({
            attempt: presentAssessmentAttempt(attempt, questions, { includeResult: false }),
          });
        }
        throw new AppError(409, 'You have already completed this assessment', 'ALREADY_ATTEMPTED');
      }

      if (assessment.status !== 'published' || now > assessment.endsAt) {
        throw new AppError(400, 'This assessment has ended.', 'ENDED');
      }
      if (assessment.requireAttendance && !(await hasTodayAttendanceMarked(req.auth!.sub))) {
        throw new AppError(
          403,
          "Mark today's attendance before starting the assessment.",
          'ATTENDANCE_REQUIRED',
        );
      }

      const questionCount = await prisma.assessmentQuestion.count({
        where: { assessmentId: assessment.id, active: true },
      });
      if (questionCount === 0) throw new AppError(400, 'This assessment has no questions yet');

      const startedAt = new Date();
      const created = await prisma.assessmentAttempt.create({
        data: {
          studentId: req.auth!.sub,
          assessmentId: assessment.id,
          startedAt,
          deadlineAt: new Date(startedAt.getTime() + assessment.durationSeconds * 1000),
          status: 'in_progress',
        },
      });
      const attempt = await loadAttemptForStudent(created.id, req.auth!.sub);
      const questions = await activeQuestions(assessment.id);
      res.status(201).json({
        attempt: presentAssessmentAttempt(attempt, questions, { includeResult: false }),
      });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/:id/reset',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(resetSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      const assessment = await loadAssessment(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof resetSchema>;
      const attempts = await prisma.assessmentAttempt.findMany({
        where: {
          assessmentId: assessment.id,
          student: realStudentWhere,
          ...(body.all
            ? {}
            : {
                studentId: body.studentId ? body.studentId : { in: body.studentIds ?? [] },
              }),
        },
        include: {
          responses: true,
          assessment: { include: { questions: { where: { active: true } } } },
        },
      });
      if (attempts.length === 0) throw new AppError(404, 'No matching attempts found');

      const now = new Date();
      const deadlineAt = new Date(now.getTime() + assessment.durationSeconds * 1000);
      let continued = 0;
      let restarted = 0;
      let skipped = 0;

      await prisma.$transaction(async (tx) => {
        for (const attempt of attempts) {
          const complete = isAttemptComplete(attempt.assessment.questions, attempt.responses);
          if (body.mode === 'continue') {
            if (attempt.status !== 'in_progress' && complete) {
              skipped += 1;
              continue;
            }
            await tx.assessmentAttempt.update({
              where: { id: attempt.id },
              data: {
                status: 'in_progress',
                startedAt: now,
                deadlineAt,
                submittedAt: null,
                resultJson: Prisma.DbNull,
              },
            });
            continued += 1;
            continue;
          }
          await tx.assessmentResponse.deleteMany({ where: { attemptId: attempt.id } });
          await tx.assessmentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: 'in_progress',
              startedAt: now,
              deadlineAt,
              submittedAt: null,
              resultJson: Prisma.DbNull,
            },
          });
          restarted += 1;
        }
      });

      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'assessment.reattempt',
        entityType: 'Assessment',
        entityId: assessment.id,
        metadata: {
          mode: body.mode,
          all: body.all === true,
          continued,
          restarted,
          skipped,
        },
      });
      const studentIds = [...new Set(attempts.map((a) => a.studentId))];
      emitInvalidate(
        { courseId: assessment.courseId },
        {
          tags: ['assessments', 'attempts', 'dashboard'],
          courseId: assessment.courseId!,
          ids: [assessment.id, ...studentIds],
        },
      );
      for (const studentId of studentIds) {
        emitInvalidate(
          { userId: studentId },
          {
            tags: ['assessments', 'attempts', 'dashboard'],
            courseId: assessment.courseId!,
            ids: [assessment.id],
          },
        );
      }
      res.json({ ok: true, continued, restarted, skipped });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.get('/:id', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const role = req.auth?.role;
    if (role === 'admin' || role === 'super_admin' || role === 'chairman') {
      const assessment = await prisma.assessment.findUnique({
        where: { id: req.params.id },
        include: { questions: { orderBy: { orderIndex: 'asc' } } },
      });
      if (!assessment) throw new AppError(404, 'Assessment not found');
      const attemptCount = await prisma.assessmentAttempt.count({
        where: { assessmentId: assessment.id, student: realStudentWhere },
      });
      return res.json({
        assessment: withIstWindow({
          ...assessment,
          questions: assessment.questions.map(presentQuestion),
          _count: { questions: assessment.questions.length, attempts: attemptCount },
        }),
      });
    }
    if (role !== 'student') throw new AppError(403, 'Forbidden');
    const scope = await resolveStudentProgramScope(req.auth!.sub);
    const assessment = await prisma.assessment.findFirst({
      where: { id: req.params.id, ...contentWhere(scope) },
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    if (!assessment) throw new AppError(404, 'Assessment not found');
    if (assessment.status === 'draft') throw new AppError(404, 'Assessment not found');
    res.json({
      assessment: {
        id: assessment.id,
        name: assessment.name,
        type: assessment.type,
        ...serializeIstWindow(assessment),
        durationSeconds: assessment.durationSeconds,
        requireAttendance: assessment.requireAttendance,
        resultVisible: assessment.resultVisible,
        questionCount: assessment.questions.filter((q) => q.active).length,
        allowPrevious: assessment.allowPrevious,
      },
    });
  } catch (err) {
    next(err);
  }
});

assessmentsRouter.patch(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(assessmentSchema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      const existing = await loadAssessment(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof assessmentSchema>;
      const nextWindow = {
        scheduledDate: body.scheduledDate ?? calendarYmd(existing.scheduledDate),
        startsAt: body.startsAt ?? existing.startsAt.toISOString(),
        endsAt: body.endsAt ?? existing.endsAt.toISOString(),
        startTime: body.startTime,
        endTime: body.endTime,
      };
      const { date, startsAt, endsAt, ymd } = istWindowFromInput(nextWindow);
      assertWindow(ymd, startsAt, endsAt);
      const assessment = await prisma.assessment.update({
        where: { id: existing.id },
        data: {
          ...(body.name != null ? { name: body.name } : {}),
          scheduledDate: date,
          startsAt,
          endsAt,
          ...(body.durationSeconds != null ? { durationSeconds: body.durationSeconds } : {}),
          ...(body.requireAttendance != null ? { requireAttendance: body.requireAttendance } : {}),
          ...(body.resultVisible != null ? { resultVisible: body.resultVisible } : {}),
          ...(body.allowPrevious != null ? { allowPrevious: body.allowPrevious } : {}),
          ...(body.status != null ? { status: body.status } : {}),
        },
      });
      emitInvalidate(
        { courseId: assessment.courseId },
        {
          tags: ['assessments', 'dashboard'],
          courseId: assessment.courseId!,
          ids: [assessment.id],
        },
      );
      res.json({ assessment: withIstWindow(assessment) });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.delete(
  '/:id',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(confirmAdminPasswordSchema),
  async (req: AuthedRequest & ScopedRequest, res, next) => {
    try {
      await verifyActingAdminPassword(req.auth!.sub, req.body.password as string);
      const id = req.params.id;
      const assessment = await loadAssessment(id, scopeQuery(req));
      const [questionCount, attemptCount] = await Promise.all([
        prisma.assessmentQuestion.count({ where: { assessmentId: id } }),
        prisma.assessmentAttempt.count({ where: { assessmentId: id } }),
      ]);
      await writeAudit({
        actorId: req.auth!.sub,
        actorRole: 'admin',
        action: 'assessment.delete',
        entityType: 'Assessment',
        entityId: id,
        metadata: {
          name: assessment.name,
          status: assessment.status,
          questionCount,
          attemptCount,
        },
      });
      await prisma.assessment.delete({ where: { id } });
      if (assessment.courseId) {
        emitInvalidate(
          { courseId: assessment.courseId },
          {
            tags: ['assessments', 'dashboard'],
            courseId: assessment.courseId,
            ids: [id],
          },
        );
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/:id/questions',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(questionSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const assessment = await loadAssessment(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof questionSchema>;
      const dimensionKey = dimensionFromQuestionNo(body.questionNo);
      const count = await prisma.assessmentQuestion.count({
        where: { assessmentId: assessment.id },
      });
      const question = await prisma.assessmentQuestion.create({
        data: {
          assessmentId: assessment.id,
          text: body.text,
          setKey: normalizeSetKey(body.setKey, dimensionKey),
          questionNo: body.questionNo,
          dimensionKey,
          orderIndex: body.orderIndex ?? count,
          active: body.active ?? true,
        },
      });
      res.status(201).json({ question: presentQuestion(question) });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.patch(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(questionSchema.partial()),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadAssessment(req.params.id, scopeQuery(req));
      const question = await prisma.assessmentQuestion.findFirst({
        where: { id: req.params.questionId, assessmentId: req.params.id },
      });
      if (!question) throw new AppError(404, 'Question not found');
      const body = req.body as z.infer<typeof questionSchema>;
      const setKey = body.setKey ?? question.setKey;
      const questionNo = body.questionNo ?? question.questionNo;
      const dimensionKey = dimensionFromQuestionNo(questionNo);
      const updated = await prisma.assessmentQuestion.update({
        where: { id: question.id },
        data: {
          ...(body.text != null ? { text: body.text } : {}),
          setKey: normalizeSetKey(setKey, dimensionKey),
          ...(body.questionNo != null ? { questionNo: body.questionNo } : {}),
          dimensionKey,
          ...(body.orderIndex != null ? { orderIndex: body.orderIndex } : {}),
          ...(body.active != null ? { active: body.active } : {}),
        },
      });
      res.json({ question: presentQuestion(updated) });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.post(
  '/:id/questions/bulk-delete',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(bulkDeleteSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const assessment = await loadAssessment(req.params.id, scopeQuery(req));
      const body = req.body as z.infer<typeof bulkDeleteSchema>;
      const deleted = await prisma.assessmentQuestion.deleteMany({
        where:
          'all' in body && body.all
            ? { assessmentId: assessment.id }
            : { assessmentId: assessment.id, id: { in: 'ids' in body ? body.ids : [] } },
      });
      res.json({ deleted: deleted.count });
    } catch (err) {
      next(err);
    }
  },
);

assessmentsRouter.delete(
  '/:id/questions/:questionId',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  async (req: ScopedRequest, res, next) => {
    try {
      await loadAssessment(req.params.id, scopeQuery(req));
      const question = await prisma.assessmentQuestion.findFirst({
        where: { id: req.params.questionId, assessmentId: req.params.id },
      });
      if (!question) throw new AppError(404, 'Question not found');
      await prisma.assessmentQuestion.delete({ where: { id: question.id } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  },
);
