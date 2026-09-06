import { prisma } from './prisma.js';
import { shuffle } from './shuffle.js';
import { scoreMcq } from './scoring.js';
import { AppError } from './errors.js';
import { scheduleDailyScoreRefresh } from './daily-score-engine.js';
import { emitAttemptFinalized } from '../socket/emitter.js';

export function isTimeExpired(attempt: { deadlineAt: Date }) {
  return attempt.deadlineAt.getTime() <= Date.now();
}

export function computeLiveScore(responses: { isCorrect: boolean; marks: number }[]) {
  return responses.filter((r) => r.isCorrect).reduce((sum, r) => sum + (r.marks || 1), 0);
}

function scoreFromResponses(
  questionOrder: string[],
  responses: { questionId: string; isCorrect: boolean; marks: number }[],
) {
  let score = 0;
  for (const qid of questionOrder) {
    const response = responses.find((r) => r.questionId === qid);
    if (response?.isCorrect) score += response.marks || 1;
  }
  return score;
}

export async function rescoreAttempt(attemptId: string) {
  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: { responses: true },
  });
  if (!attempt || attempt.status === 'in_progress') return attempt;

  const score = scoreFromResponses(attempt.questionOrder, attempt.responses);
  return prisma.quizAttempt.update({
    where: { id: attemptId },
    data: {
      score,
      maxScore: attempt.questionOrder.length,
    },
  });
}

export async function finalizeAttempt(attemptId: string, autoSubmitted: boolean) {
  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      responses: true,
      quiz: { include: { questions: { where: { active: true }, include: { options: true } } } },
    },
  });
  if (!attempt || attempt.status !== 'in_progress') return attempt;

  const score = scoreFromResponses(attempt.questionOrder, attempt.responses);

  const updated = await prisma.quizAttempt.update({
    where: { id: attemptId },
    data: {
      status: autoSubmitted ? 'auto_submitted' : 'submitted',
      submittedAt: new Date(),
      score,
      maxScore: attempt.questionOrder.length,
    },
  });
  scheduleDailyScoreRefresh(attempt.quiz.scheduledDate, attempt.quiz.courseId!);
  emitAttemptFinalized({
    attemptId: updated.id,
    quizId: attempt.quizId,
    studentId: attempt.studentId,
    courseId: attempt.quiz.courseId,
  });
  return updated;
}

export async function expireIfNeeded(attemptId: string) {
  const attempt = await prisma.quizAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt || attempt.status !== 'in_progress') return attempt;
  if (!isTimeExpired(attempt)) return attempt;
  return finalizeAttempt(attempt.id, true);
}

export async function saveResponse(
  attemptId: string,
  questionId: string,
  selectedOptionIds: string[],
) {
  const attempt = await expireIfNeeded(attemptId);
  if (!attempt) throw new AppError(404, 'Attempt not found');
  if (attempt.status !== 'in_progress') {
    throw new AppError(409, 'Attempt is locked', 'ATTEMPT_LOCKED');
  }
  if (!attempt.questionOrder.includes(questionId)) {
    throw new AppError(400, 'Question is not part of this attempt');
  }

  const question = await prisma.question.findFirst({
    where: { id: questionId, quizId: attempt.quizId, active: true },
    include: { options: true },
  });
  if (!question) throw new AppError(404, 'Question not found');

  const allowed = new Set(question.options.map((o) => o.id));
  if (selectedOptionIds.some((id) => !allowed.has(id))) {
    throw new AppError(
      400,
      'One or more selected answers are not valid options for this question. Refresh the quiz and choose from the listed options.',
    );
  }
  if (question.type === 'single_mcq' && selectedOptionIds.length > 1) {
    throw new AppError(
      400,
      'This question allows only one answer. Clear extra selections and choose a single option.',
    );
  }

  const correctIds = question.options.filter((o) => o.isCorrect).map((o) => o.id);
  const { isCorrect, marks } = scoreMcq(correctIds, selectedOptionIds);

  return prisma.studentResponse.upsert({
    where: { attemptId_questionId: { attemptId, questionId } },
    create: {
      attemptId,
      questionId,
      selectedOptionIds,
      isCorrect,
      marks,
    },
    update: {
      selectedOptionIds,
      isCorrect,
      marks,
      answeredAt: new Date(),
    },
  });
}

export async function buildAttemptOrders(
  quizId: string,
  questionShuffle: boolean,
  optionShuffle: boolean,
) {
  const questions = await prisma.question.findMany({
    where: { quizId, active: true },
    include: { options: true },
    orderBy: { orderIndex: 'asc' },
  });
  if (questions.length === 0) {
    throw new AppError(400, 'This quiz has no questions yet');
  }
  const ordered = questionShuffle ? shuffle(questions) : questions;
  const optionOrders: Record<string, string[]> = {};
  for (const q of ordered) {
    const ids = q.options.map((o) => o.id);
    optionOrders[q.id] = optionShuffle ? shuffle(ids) : ids;
  }
  return {
    questionOrder: ordered.map((q) => q.id),
    optionOrders,
    maxScore: ordered.length,
  };
}
