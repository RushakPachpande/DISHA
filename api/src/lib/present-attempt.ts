import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export async function presentAttempt(
  attemptId: string,
  includeAnswers: boolean,
  includeScore = false,
) {
  const attempt = await prisma.quizAttempt.findUnique({
    where: { id: attemptId },
    include: {
      quiz: true,
      responses: true,
    },
  });
  if (!attempt) throw new AppError(404, 'Attempt not found');
  const questions = await prisma.question.findMany({
    where: { id: { in: attempt.questionOrder }, quizId: attempt.quizId },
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
    allowPrevious: attempt.quiz.allowPrevious,
    questions: orderedQuestions,
  };
}
