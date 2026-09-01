import { createHash, timingSafeEqual } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export const PRUNE_TARGETS = [
  'students',
  'reports',
  'attendance',
  'leaderboards',
  'reattempts',
  'reflections',
  'assessments',
  'all',
] as const;
export type PruneTarget = (typeof PRUNE_TARGETS)[number];

export type PruneResult = { target: PruneTarget; deleted: Record<string, number> };

export function isPruneTarget(value: string): value is PruneTarget {
  return (PRUNE_TARGETS as readonly string[]).includes(value);
}

export function assertDevMode() {
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(403, 'This action is only available in development');
  }
}

export function assertPrunePassword(provided: string | undefined) {
  const expected = process.env.DEV_PRUNE_PASSWORD?.trim() ?? '';
  if (!expected) {
    throw new AppError(503, 'DEV_PRUNE_PASSWORD is not set');
  }
  const given = provided?.trim() ?? '';
  const left = createHash('sha256').update(given).digest();
  const right = createHash('sha256').update(expected).digest();
  if (!timingSafeEqual(left, right)) {
    throw new AppError(403, 'Invalid prune password', 'INVALID_PRUNE_PASSWORD');
  }
}

function isDevPruneDisabledError(err: unknown): err is AppError {
  return err instanceof AppError && err.statusCode === 403;
}

export function formatPruneCliError(err: unknown): string {
  if (isDevPruneDisabledError(err)) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}

function courseFilter(courseId?: string) {
  return courseId ? { courseId } : {};
}

export async function pruneStudents(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx, courseId);
    const records = await tx.attendanceRecord.deleteMany({
      where: courseId ? { student: { courseId } } : undefined,
    });
    const students = await tx.student.deleteMany({ where: courseFilter(courseId) });
    return {
      target: 'students',
      deleted: {
        ...activity,
        attendanceRecords: records.count,
        students: students.count,
      },
    };
  });
}

export async function pruneAttendance(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const attendance = await wipeAttendance(tx, courseId);
    return {
      target: 'attendance',
      deleted: attendance,
    };
  });
}

export async function pruneLeaderboards(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const responses = await tx.studentResponse.deleteMany({
      where: courseId ? { attempt: { quiz: { courseId } } } : undefined,
    });
    const attempts = await tx.quizAttempt.deleteMany({
      where: courseId ? { quiz: { courseId } } : undefined,
    });
    const quizzes = await resetLeaderboardMetadata(tx, courseId);
    return {
      target: 'leaderboards',
      deleted: {
        studentResponses: responses.count,
        quizAttempts: attempts.count,
        quizzesReset: quizzes.count,
      },
    };
  });
}

export async function pruneReattempts(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const reattemptAttempts = await tx.quizAttempt.findMany({
      where: {
        reattemptOf: { not: null },
        ...(courseId ? { quiz: { courseId } } : {}),
      },
      select: { id: true },
    });
    const reattemptIds = reattemptAttempts.map((row) => row.id);

    const responses = reattemptIds.length
      ? await tx.studentResponse.deleteMany({ where: { attemptId: { in: reattemptIds } } })
      : { count: 0 };
    const attempts = reattemptIds.length
      ? await tx.quizAttempt.deleteMany({ where: { id: { in: reattemptIds } } })
      : { count: 0 };
    const grants = await tx.reattemptGrant.deleteMany({
      where: courseId ? { quiz: { courseId } } : undefined,
    });
    const restored = await restoreOriginalAuthoritativeAttempts(tx);

    return {
      target: 'reattempts',
      deleted: {
        studentResponses: responses.count,
        quizAttempts: attempts.count,
        reattemptGrants: grants.count,
        attemptsRestored: restored,
      },
    };
  });
}

export async function pruneReports(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx, courseId);
    const attendance = await wipeAttendance(tx, courseId);
    const assessments = await wipeAssessmentAttempts(tx, courseId);
    return {
      target: 'reports',
      deleted: { ...activity, ...attendance, ...assessments },
    };
  });
}

export async function pruneReflections(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const reflections = await wipeReflections(tx, courseId);
    return {
      target: 'reflections',
      deleted: reflections,
    };
  });
}

export async function pruneAssessments(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const assessments = await wipeAssessmentAttempts(tx, courseId);
    return {
      target: 'assessments',
      deleted: assessments,
    };
  });
}

/**
 * Union of students + attendance + leaderboards + reattempts + reports.
 * Keeps quizzes, groups, chairman mappings, AdminUser, Specialization, SystemSetting.
 * Development only — blocked when NODE_ENV=production.
 */
export async function pruneAll(courseId?: string): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx, courseId);
    const attendance = await wipeAttendance(tx, courseId);
    const assessments = await wipeAssessmentAttempts(tx, courseId);
    const students = await tx.student.deleteMany({ where: courseFilter(courseId) });
    const quizzes = await resetLeaderboardMetadata(tx, courseId);

    return {
      target: 'all',
      deleted: {
        ...activity,
        ...attendance,
        ...assessments,
        students: students.count,
        quizzesReset: quizzes.count,
      },
    };
  });
}

export async function runPrune(target: PruneTarget, courseId?: string): Promise<PruneResult> {
  assertDevMode();
  switch (target) {
    case 'students':
      return pruneStudents(courseId);
    case 'reports':
      return pruneReports(courseId);
    case 'attendance':
      return pruneAttendance(courseId);
    case 'leaderboards':
      return pruneLeaderboards(courseId);
    case 'reattempts':
      return pruneReattempts(courseId);
    case 'reflections':
      return pruneReflections(courseId);
    case 'assessments':
      return pruneAssessments(courseId);
    case 'all':
      return pruneAll(courseId);
  }
}

type Tx = Prisma.TransactionClient;

async function wipeQuizActivity(tx: Tx, courseId?: string) {
  const responses = await tx.studentResponse.deleteMany({
    where: courseId ? { attempt: { quiz: { courseId } } } : undefined,
  });
  const attempts = await tx.quizAttempt.deleteMany({
    where: courseId ? { quiz: { courseId } } : undefined,
  });
  const grants = await tx.reattemptGrant.deleteMany({
    where: courseId ? { quiz: { courseId } } : undefined,
  });
  return {
    studentResponses: responses.count,
    quizAttempts: attempts.count,
    reattemptGrants: grants.count,
  };
}

async function wipeAttendance(tx: Tx, courseId?: string) {
  const records = await tx.attendanceRecord.deleteMany({
    where: courseId ? { session: { courseId } } : undefined,
  });
  const sessions = await tx.attendanceSession.deleteMany({ where: courseFilter(courseId) });
  return {
    attendanceRecords: records.count,
    attendanceSessions: sessions.count,
  };
}

async function wipeAssessmentAttempts(tx: Tx, courseId?: string) {
  const responses = await tx.assessmentResponse.deleteMany({
    where: courseId ? { attempt: { assessment: { courseId } } } : undefined,
  });
  const attempts = await tx.assessmentAttempt.deleteMany({
    where: courseId ? { assessment: { courseId } } : undefined,
  });
  return {
    assessmentResponses: responses.count,
    assessmentAttempts: attempts.count,
  };
}

async function wipeReflections(tx: Tx, courseId?: string) {
  const answers = await tx.reflectionAnswer.deleteMany({
    where: courseId ? { submission: { reflection: { courseId } } } : undefined,
  });
  const submissions = await tx.reflectionSubmission.deleteMany({
    where: courseId ? { reflection: { courseId } } : undefined,
  });
  const questions = await tx.reflectionQuestion.deleteMany({
    where: courseId ? { reflection: { courseId } } : undefined,
  });
  const reflections = await tx.reflection.deleteMany({ where: courseFilter(courseId) });
  return {
    reflectionAnswers: answers.count,
    reflectionSubmissions: submissions.count,
    reflectionQuestions: questions.count,
    reflections: reflections.count,
  };
}

async function resetLeaderboardMetadata(tx: Tx, courseId?: string) {
  return tx.quiz.updateMany({
    where: courseFilter(courseId),
    data: {
      leaderboardReleasedAt: null,
      dailyLeaderboardVisible: true,
      overallLeaderboardVisible: true,
      dailyGroupLeaderboardVisible: true,
      overallGroupLeaderboardVisible: true,
      countsForGroupLeaderboard: true,
    },
  });
}

async function restoreOriginalAuthoritativeAttempts(tx: Tx) {
  const demoted = await tx.quizAttempt.findMany({
    where: { isAuthoritative: false },
    select: { id: true, studentId: true, quizId: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  if (demoted.length === 0) return 0;

  const authoritative = await tx.quizAttempt.findMany({
    where: { isAuthoritative: true },
    select: { studentId: true, quizId: true },
  });
  const hasAuth = new Set(authoritative.map((row) => `${row.studentId}:${row.quizId}`));
  const restoreIds: string[] = [];
  for (const row of demoted) {
    const key = `${row.studentId}:${row.quizId}`;
    if (hasAuth.has(key)) continue;
    restoreIds.push(row.id);
    hasAuth.add(key);
  }
  if (restoreIds.length === 0) return 0;

  const updated = await tx.quizAttempt.updateMany({
    where: { id: { in: restoreIds } },
    data: { isAuthoritative: true },
  });
  return updated.count;
}
