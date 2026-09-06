import { Prisma } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { computeAssessmentResult, type AssessmentResult } from './assessment-engines/index.js';
import { isTimeExpired } from './attempt-lifecycle.js';
import { istDayBounds } from './ist-date.js';
import { emitAttemptFinalized } from '../socket/emitter.js';

type AttemptWithRelations = Prisma.AssessmentAttemptGetPayload<{
  include: {
    assessment: true;
    responses: true;
    student: { select: { fullName: true; email: true } };
  };
}>;

export function remainingMs(attempt: { deadlineAt: Date }, now = new Date()) {
  return Math.max(0, attempt.deadlineAt.getTime() - now.getTime());
}

export async function resolveStudentTodayAssessmentId(courseId: string) {
  const { start, end } = istDayBounds();
  const row = await prisma.assessment.findFirst({
    where: {
      courseId,
      status: 'published',
      scheduledDate: { gte: start, lt: end },
    },
    orderBy: { startsAt: 'desc' },
  });
  return row?.id ?? null;
}

export function isAttemptComplete(
  questions: { id: string }[],
  responses: { questionId: string; answeredYes: boolean | null }[],
) {
  if (questions.length === 0) return false;
  const byQuestion = new Map(responses.map((row) => [row.questionId, row.answeredYes]));
  return questions.every((question) => {
    const value = byQuestion.get(question.id);
    return value === true || value === false;
  });
}

export async function expireAssessmentIfNeeded(attemptId: string) {
  const attempt = await prisma.assessmentAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.status !== 'in_progress') return attempt;
  if (!isTimeExpired(attempt)) return attempt;
  return finalizeAssessmentAttempt(attempt.id, true);
}

export async function finalizeAssessmentAttempt(attemptId: string, autoSubmitted: boolean) {
  const attempt = await prisma.assessmentAttempt.findUnique({
    where: { id: attemptId },
    include: {
      assessment: { include: { questions: { where: { active: true } } } },
      responses: true,
    },
  });
  if (!attempt || attempt.status !== 'in_progress') return attempt;

  const complete = isAttemptComplete(attempt.assessment.questions, attempt.responses);
  const result = complete
    ? resultFromAttempt(attempt.assessment.type, attempt.assessment.questions, attempt.responses)
    : null;
  const updated = await prisma.assessmentAttempt.update({
    where: { id: attemptId },
    data: {
      status: autoSubmitted ? 'auto_submitted' : 'submitted',
      submittedAt: new Date(),
      resultJson: result === null ? Prisma.DbNull : (result as unknown as Prisma.InputJsonValue),
    },
  });
  emitAttemptFinalized({
    attemptId: updated.id,
    assessmentId: attempt.assessmentId,
    studentId: attempt.studentId,
    courseId: attempt.assessment.courseId,
  });
  return updated;
}

export function resultFromAttempt(
  type: string,
  questions: { id: string; dimensionKey: string }[],
  responses: { questionId: string; answeredYes: boolean | null }[],
): AssessmentResult {
  if (type !== 'enneagram') {
    throw new AppError(400, 'Unsupported assessment type');
  }
  const byQuestion = new Map(responses.map((row) => [row.questionId, row.answeredYes]));
  return computeAssessmentResult(
    'enneagram',
    questions.map((question) => ({
      dimensionKey: question.dimensionKey,
      answeredYes: byQuestion.get(question.id) ?? null,
    })),
  );
}

export function parseStoredResult(value: Prisma.JsonValue | null): AssessmentResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.type !== 'enneagram') return null;
  return value as unknown as AssessmentResult;
}

export async function saveAssessmentResponse(
  attemptId: string,
  questionId: string,
  answeredYes: boolean,
) {
  const attempt = await expireAssessmentIfNeeded(attemptId);
  if (!attempt) throw new AppError(404, 'Attempt not found');
  if (attempt.status !== 'in_progress') {
    throw new AppError(409, 'Attempt is locked', 'ATTEMPT_LOCKED');
  }

  const question = await prisma.assessmentQuestion.findFirst({
    where: { id: questionId, assessmentId: attempt.assessmentId, active: true },
  });
  if (!question) throw new AppError(404, 'Question not found');

  return prisma.assessmentResponse.upsert({
    where: { attemptId_questionId: { attemptId, questionId } },
    create: { attemptId, questionId, answeredYes },
    update: { answeredYes, answeredAt: new Date() },
  });
}

export function presentAssessmentAttempt(
  attempt: AttemptWithRelations,
  questions: {
    id: string;
    text: string;
    setKey: string;
    questionNo: number;
    dimensionKey: string;
    orderIndex: number;
  }[],
  options: { includeResult: boolean },
) {
  const byQuestion = new Map(attempt.responses.map((row) => [row.questionId, row.answeredYes]));
  const complete = isAttemptComplete(questions, attempt.responses);
  const stored = parseStoredResult(attempt.resultJson);
  const result =
    options.includeResult && attempt.status !== 'in_progress' && complete ? stored : null;

  return {
    id: attempt.id,
    assessmentId: attempt.assessmentId,
    assessmentName: attempt.assessment.name,
    assessmentType: attempt.assessment.type,
    allowPrevious: attempt.assessment.allowPrevious,
    status: attempt.status,
    complete,
    startedAt: attempt.startedAt,
    deadlineAt: attempt.deadlineAt,
    submittedAt: attempt.submittedAt,
    serverNow: new Date().toISOString(),
    remainingMs: remainingMs(attempt),
    resultVisible: attempt.assessment.resultVisible,
    studentName: attempt.student.fullName ?? attempt.student.email,
    result,
    questions: questions.map((question) => ({
      id: question.id,
      text: question.text,
      setKey: question.setKey,
      questionNo: question.questionNo,
      answeredYes: byQuestion.get(question.id) ?? null,
    })),
  };
}
