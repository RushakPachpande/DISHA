import { Prisma } from '../../src/generated/prisma/client.js';
import { resultFromAttempt } from '../../src/lib/assessment-lifecycle.js';
import { prisma } from '../../src/lib/prisma.js';
import { realActiveStudentWhere } from '../../src/lib/real-student.js';
import { ENNEAGRAM_ASSESSMENT_NAME } from './enneagram-assessment.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

const YES_PROB_MIN = 0.35;
const YES_PROB_MAX = 0.65;
const MIN_SUBMIT_MS = 60_000;

function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}

function randomInt(min: number, max: number) {
  return Math.floor(randomBetween(min, max + 1));
}

function perStudentYesProbability() {
  return randomBetween(YES_PROB_MIN, YES_PROB_MAX);
}

function resolveAttemptTimes(assessment: {
  startsAt: Date;
  endsAt: Date;
  durationSeconds: number;
}) {
  const durationMs = assessment.durationSeconds * 1000;
  const windowStart = assessment.startsAt.getTime();
  const windowEnd = assessment.endsAt.getTime();
  const latestStart = windowEnd - durationMs;

  if (latestStart >= windowStart + MIN_SUBMIT_MS) {
    const startedAtMs = randomBetween(windowStart, latestStart);
    const maxSubmitOffset = Math.min(durationMs, windowEnd - startedAtMs);
    const submitOffsetMs = randomBetween(MIN_SUBMIT_MS, maxSubmitOffset);
    return {
      startedAt: new Date(startedAtMs),
      submittedAt: new Date(startedAtMs + submitOffsetMs),
      deadlineAt: new Date(startedAtMs + durationMs),
    };
  }

  const now = Date.now();
  const daysAgo = randomInt(1, 7);
  const startedAtMs = now - daysAgo * 24 * 60 * 60 * 1000 - randomBetween(0, 4 * 60 * 60 * 1000);
  const submitOffsetMs = randomBetween(MIN_SUBMIT_MS, durationMs);
  return {
    startedAt: new Date(startedAtMs),
    submittedAt: new Date(startedAtMs + submitOffsetMs),
    deadlineAt: new Date(startedAtMs + durationMs),
  };
}

function randomResponses(
  questions: { id: string; dimensionKey: string }[],
  yesProbability: number,
  answeredAt: Date,
) {
  return questions.map((question) => ({
    questionId: question.id,
    answeredYes: Math.random() < yesProbability,
    answeredAt,
  }));
}

export async function seedEnneagramDemoAttempts() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('This seed is dev-only. Do not run on production.');
  }

  const assessment = await prisma.assessment.findFirst({
    where: { name: ENNEAGRAM_ASSESSMENT_NAME },
    include: {
      questions: { where: { active: true }, orderBy: { orderIndex: 'asc' } },
    },
  });

  if (!assessment) {
    throw new Error('Enneagram assessment not found. Run `npm run prisma:seed:enneagram` first.');
  }

  if (assessment.questions.length === 0) {
    throw new Error('Enneagram assessment has no active questions.');
  }

  const students = await prisma.student.findMany({
    where: realActiveStudentWhere,
    select: { id: true, fullName: true, email: true },
    orderBy: { createdAt: 'asc' },
  });

  const existingAttempts = await prisma.assessmentAttempt.findMany({
    where: { assessmentId: assessment.id, studentId: { in: students.map((row) => row.id) } },
    select: { studentId: true },
  });
  const attemptedStudentIds = new Set(existingAttempts.map((row) => row.studentId));

  let created = 0;
  let skipped = 0;

  for (const student of students) {
    if (attemptedStudentIds.has(student.id)) {
      skipped += 1;
      continue;
    }

    const yesProbability = perStudentYesProbability();
    const { startedAt, submittedAt, deadlineAt } = resolveAttemptTimes(assessment);
    const responses = randomResponses(assessment.questions, yesProbability, submittedAt);
    const result = resultFromAttempt(assessment.type, assessment.questions, responses);

    await prisma.$transaction(async (tx) => {
      await tx.assessmentAttempt.create({
        data: {
          studentId: student.id,
          assessmentId: assessment.id,
          startedAt,
          deadlineAt,
          submittedAt,
          status: 'submitted',
          resultJson: result as unknown as Prisma.InputJsonValue,
          responses: {
            createMany: {
              data: responses.map((row) => ({
                questionId: row.questionId,
                answeredYes: row.answeredYes,
                answeredAt: row.answeredAt,
              })),
            },
          },
        },
      });
    });

    created += 1;
    console.log(`  + ${student.fullName} (${student.email})`);
  }

  console.log('');
  console.log(
    `Enneagram demo attempts: ${created} created, ${skipped} skipped (existing), ${students.length} total students`,
  );
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('Enneagram demo attempts', seedEnneagramDemoAttempts);
}
