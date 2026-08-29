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

export async function pruneStudents(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx);
    const records = await tx.attendanceRecord.deleteMany();
    const students = await tx.student.deleteMany();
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

export async function pruneAttendance(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const attendance = await wipeAttendance(tx);
    return {
      target: 'attendance',
      deleted: attendance,
    };
  });
}

export async function pruneLeaderboards(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const responses = await tx.studentResponse.deleteMany();
    const attempts = await tx.quizAttempt.deleteMany();
    const quizzes = await resetLeaderboardMetadata(tx);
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

export async function pruneReattempts(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const reattemptAttempts = await tx.quizAttempt.findMany({
      where: { reattemptOf: { not: null } },
      select: { id: true },
    });
    const reattemptIds = reattemptAttempts.map((row) => row.id);

    const responses = reattemptIds.length
      ? await tx.studentResponse.deleteMany({ where: { attemptId: { in: reattemptIds } } })
      : { count: 0 };
    const attempts = reattemptIds.length
      ? await tx.quizAttempt.deleteMany({ where: { id: { in: reattemptIds } } })
      : { count: 0 };
    const grants = await tx.reattemptGrant.deleteMany();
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

export async function pruneReports(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx);
    const attendance = await wipeAttendance(tx);
    const assessments = await wipeAssessmentAttempts(tx);
    return {
      target: 'reports',
      deleted: { ...activity, ...attendance, ...assessments },
    };
  });
}

export async function pruneReflections(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const reflections = await wipeReflections(tx);
    return {
      target: 'reflections',
      deleted: reflections,
    };
  });
}

export async function pruneAssessments(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const assessments = await wipeAssessmentAttempts(tx);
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
export async function pruneAll(): Promise<PruneResult> {
  assertDevMode();
  return prisma.$transaction(async (tx) => {
    const activity = await wipeQuizActivity(tx);
    const attendance = await wipeAttendance(tx);
    const assessments = await wipeAssessmentAttempts(tx);
    const students = await tx.student.deleteMany();
    const quizzes = await resetLeaderboardMetadata(tx);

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

export async function runPrune(target: PruneTarget): Promise<PruneResult> {
  assertDevMode();
  switch (target) {
    case 'students':
      return pruneStudents();
    case 'reports':
      return pruneReports();
    case 'attendance':
      return pruneAttendance();
    case 'leaderboards':
      return pruneLeaderboards();
    case 'reattempts':
      return pruneReattempts();
    case 'reflections':
      return pruneReflections();
    case 'assessments':
      return pruneAssessments();
    case 'all':
      return pruneAll();
  }
}

type Tx = Prisma.TransactionClient;

async function wipeQuizActivity(tx: Tx) {
  const responses = await tx.studentResponse.deleteMany();
  const attempts = await tx.quizAttempt.deleteMany();
  const grants = await tx.reattemptGrant.deleteMany();
  return {
    studentResponses: responses.count,
    quizAttempts: attempts.count,
    reattemptGrants: grants.count,
  };
}

async function wipeAttendance(tx: Tx) {
  const records = await tx.attendanceRecord.deleteMany();
  const sessions = await tx.attendanceSession.deleteMany();
  return {
    attendanceRecords: records.count,
    attendanceSessions: sessions.count,
  };
}

async function wipeAssessmentAttempts(tx: Tx) {
  const responses = await tx.assessmentResponse.deleteMany();
  const attempts = await tx.assessmentAttempt.deleteMany();
  return {
    assessmentResponses: responses.count,
    assessmentAttempts: attempts.count,
  };
}

async function wipeReflections(tx: Tx) {
  const answers = await tx.reflectionAnswer.deleteMany();
  const submissions = await tx.reflectionSubmission.deleteMany();
  const questions = await tx.reflectionQuestion.deleteMany();
  const reflections = await tx.reflection.deleteMany();
  return {
    reflectionAnswers: answers.count,
    reflectionSubmissions: submissions.count,
    reflectionQuestions: questions.count,
    reflections: reflections.count,
  };
}

async function resetLeaderboardMetadata(tx: Tx) {
  return tx.quiz.updateMany({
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
