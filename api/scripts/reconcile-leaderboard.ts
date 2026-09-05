/**
 * Repair quiz attempt scores and print per-course daily leaderboard diagnostics.
 * Multi-college aware: daily boards are resolved per course.
 *
 * Usage (from api/):
 *   npm run reconcile:leaderboard
 *   npm run reconcile:leaderboard -- --course-id=<uuid>
 *   npm run reconcile:leaderboard -- --college=ASM --code=PGDM
 */
import '../src/config/load-env.js';
import { finalizeAttempt, rescoreAttempt } from '../src/lib/attempt-lifecycle.js';
import { dailyIndividual, dailyGroup } from '../src/lib/leaderboard.js';
import { prisma } from '../src/lib/prisma.js';
import { LEADERBOARD_ATTEMPT_STATUSES, resolveDailyQuizId } from '../src/lib/resolve-quiz.js';

function parseArgs(argv: string[]) {
  let courseId: string | undefined;
  let collegeName: string | undefined;
  let courseCode: string | undefined;

  for (const arg of argv) {
    if (arg.startsWith('--course-id=')) courseId = arg.slice('--course-id='.length).trim();
    else if (arg.startsWith('--college=')) collegeName = arg.slice('--college='.length).trim();
    else if (arg.startsWith('--code=')) courseCode = arg.slice('--code='.length).trim();
  }

  return { courseId, collegeName, courseCode };
}

async function loadCourses(filter: {
  courseId?: string;
  collegeName?: string;
  courseCode?: string;
}) {
  if (filter.courseId) {
    const course = await prisma.course.findUnique({
      where: { id: filter.courseId },
      include: { college: true },
    });
    if (!course) throw new Error(`Course not found: ${filter.courseId}`);
    return [course];
  }

  if (filter.collegeName || filter.courseCode) {
    const courses = await prisma.course.findMany({
      where: {
        active: true,
        ...(filter.courseCode ? { code: filter.courseCode } : {}),
        ...(filter.collegeName
          ? { college: { name: { equals: filter.collegeName, mode: 'insensitive' } } }
          : {}),
      },
      include: { college: true },
      orderBy: [{ college: { name: 'asc' } }, { code: 'asc' }],
    });
    if (courses.length === 0) {
      throw new Error(
        `No active course matched college=${filter.collegeName ?? '*'} code=${filter.courseCode ?? '*'}`,
      );
    }
    return courses;
  }

  return prisma.course.findMany({
    where: { active: true },
    include: { college: true },
    orderBy: [{ college: { name: 'asc' } }, { code: 'asc' }],
  });
}

async function main() {
  const now = new Date();
  const filter = parseArgs(process.argv.slice(2));

  console.log('=== Leaderboard reconcile (DISHA multi-course) ===');
  console.log('Time:', now.toISOString());

  const expired = await prisma.quizAttempt.findMany({
    where: { status: 'in_progress', deadlineAt: { lte: now } },
    select: { id: true, quizId: true, studentId: true },
  });
  console.log('Expired in_progress attempts:', expired.length);
  for (const row of expired) {
    await finalizeAttempt(row.id, true);
  }

  const finalized = await prisma.quizAttempt.findMany({
    where: {
      isAuthoritative: true,
      disqualified: false,
      status: { in: ['submitted', 'auto_submitted'] },
    },
    select: { id: true },
  });
  console.log('Rescoring finalized authoritative attempts:', finalized.length);
  for (const row of finalized) {
    await rescoreAttempt(row.id);
  }

  const counts = await prisma.quizAttempt.groupBy({
    by: ['quizId', 'status', 'isAuthoritative', 'disqualified'],
    _count: true,
  });
  console.log('Attempt counts by quiz/status/authoritative/disqualified:');
  console.log(JSON.stringify(counts, null, 2));

  const courses = await loadCourses(filter);
  console.log(`\nDaily boards for ${courses.length} course(s):`);

  for (const course of courses) {
    const label = `${course.college.name}/${course.code}`;
    const quizId = await resolveDailyQuizId(course.id);
    if (!quizId) {
      console.log(`  ${label}: no quiz resolved for daily board`);
      continue;
    }

    const quiz = await prisma.quiz.findUnique({ where: { id: quizId } });
    const ind = await dailyIndividual(quizId);
    const grp = await dailyGroup(quizId);
    console.log(`  ${label}: quiz="${quiz?.name ?? quizId}" (${quizId})`);
    console.log(`    daily individual rows: ${ind.length}`);
    console.log(`    daily group rows: ${grp.length}`);
  }

  const excluded = await prisma.quizAttempt.findMany({
    where: {
      OR: [
        { isAuthoritative: false },
        { disqualified: true },
        { status: { notIn: [...LEADERBOARD_ATTEMPT_STATUSES] } },
        { student: { isActive: false } },
        { student: { isGhost: true } },
      ],
    },
    include: {
      student: { select: { email: true, isActive: true, isGhost: true } },
      quiz: { select: { name: true, courseId: true } },
    },
    take: 20,
  });
  if (excluded.length > 0) {
    console.log('\nSample excluded attempts (up to 20):');
    for (const a of excluded) {
      console.log(
        ' -',
        a.student.email,
        a.status,
        'auth=',
        a.isAuthoritative,
        'dq=',
        a.disqualified,
        'active=',
        a.student.isActive,
        'ghost=',
        a.student.isGhost,
        'quiz=',
        a.quiz.name,
      );
    }
  }

  console.log('\nDone.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
