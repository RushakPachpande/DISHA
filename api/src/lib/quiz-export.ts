import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { istDisplayDate, istDisplayDateTime, istYmd } from './ist-date.js';
import { realStudentWhere } from './real-student.js';

export function quizExportFilename(quiz: { scheduledDate: Date; name: string }) {
  const slug =
    quiz.name
      .trim()
      .replace(/[^\w]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'quiz';
  return `quiz-${istYmd(quiz.scheduledDate)}-${slug}`;
}

/** Correct = questions marked right (1 mark each). Wrong = remaining of maxScore (incorrect + unanswered). */
export function attemptCorrectWrong(maxScore: number, responses: { isCorrect: boolean }[]) {
  const correct = responses.filter((r) => r.isCorrect).length;
  return { correct, wrong: Math.max(0, maxScore - correct) };
}

function grantNoteText(note: string | null | undefined) {
  const trimmed = note?.trim();
  return trimmed ? trimmed : '(no note)';
}

function joinQuizGrantNotes(grants: { note: string | null; grantedAt: Date }[]) {
  if (grants.length === 0) return '';
  return grants
    .map((g) => `${istDisplayDateTime(g.grantedAt)}: ${grantNoteText(g.note)}`)
    .join(' | ');
}

export async function quizResultsExport(quizId: string) {
  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    include: { _count: { select: { attempts: { where: { student: realStudentWhere } } } } },
  });
  if (!quiz) throw new AppError(404, 'Quiz not found');
  if (quiz.status !== 'closed') {
    throw new AppError(409, 'Close the quiz before exporting', 'QUIZ_NOT_CLOSED');
  }
  if (quiz._count.attempts < 1) {
    throw new AppError(400, 'No attempts for this quiz', 'NO_ATTEMPTS');
  }

  const courseStudentWhere = { ...realStudentWhere, courseId: quiz.courseId };

  const [students, attempts, grants] = await Promise.all([
    prisma.student.findMany({
      where: courseStudentWhere,
      include: { group: true },
      orderBy: { fullName: 'asc' },
    }),
    prisma.quizAttempt.findMany({
      where: { quizId: quiz.id, isAuthoritative: true, student: courseStudentWhere },
      include: { responses: { select: { isCorrect: true } } },
    }),
    prisma.reattemptGrant.findMany({
      where: { quizId: quiz.id, student: courseStudentWhere },
      orderBy: { grantedAt: 'asc' },
    }),
  ]);

  const byStudent = new Map(attempts.map((a) => [a.studentId, a]));
  const grantsByStudent = new Map<string, typeof grants>();
  for (const g of grants) {
    const list = grantsByStudent.get(g.studentId) ?? [];
    list.push(g);
    grantsByStudent.set(g.studentId, list);
  }
  const date = istDisplayDate(quiz.scheduledDate);
  const rows = students.map((student) => {
    const attempt = byStudent.get(student.id);
    const studentGrants = grantsByStudent.get(student.id) ?? [];
    const reattemptGrantCount = studentGrants.length;
    const reattemptNotes = joinQuizGrantNotes(studentGrants);
    if (!attempt) {
      return {
        name: student.fullName ?? '',
        email: student.email,
        group: student.group?.name ?? '',
        quiz: quiz.name,
        date,
        status: 'not_attempted',
        correct: '',
        wrong: '',
        score: '',
        maxScore: '',
        startedAt: '',
        submittedAt: '',
        disqualified: '',
        disqualifiedNote: '',
        reattemptGrantCount,
        reattemptNotes,
      };
    }
    const { correct, wrong } = attemptCorrectWrong(attempt.maxScore, attempt.responses);
    return {
      name: student.fullName ?? '',
      email: student.email,
      group: student.group?.name ?? '',
      quiz: quiz.name,
      date,
      status: attempt.status,
      correct,
      wrong,
      score: attempt.score,
      maxScore: attempt.maxScore,
      startedAt: istDisplayDateTime(attempt.startedAt),
      submittedAt: attempt.submittedAt ? istDisplayDateTime(attempt.submittedAt) : '',
      disqualified: attempt.disqualified ? 'yes' : 'no',
      disqualifiedNote: attempt.disqualifiedNote ?? '',
      reattemptGrantCount,
      reattemptNotes,
    };
  });

  return { rows, filename: quizExportFilename(quiz) };
}
