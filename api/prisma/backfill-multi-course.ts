/**
 * Backfill IBMR college + PGDM course and assign courseId to all scoped entities.
 * Run only against a migrated database you control — never production without explicit approval.
 *
 * Usage (from api/): npx tsx prisma/backfill-multi-course.ts
 *
 * Set BACKFILL_PRESERVE_COLLEGE_IDS=1 when importing legacy data — keeps student
 * college_id values and creates a PGDM course per college.
 */
import '../src/config/load-env.js';
import { prisma } from '../src/lib/prisma.js';

const COLLEGE_NAME = 'IBMR';
const COURSE_NAME = 'PGDM';
const COURSE_CODE = 'PGDM';

const preserveCollegeIds = process.env.BACKFILL_PRESERVE_COLLEGE_IDS === '1';

type CountRow = { label: string; total: number; missing: number };

async function countMissing(
  label: string,
  total: () => Promise<number>,
  missing: () => Promise<number>,
): Promise<CountRow> {
  const [t, m] = await Promise.all([total(), missing()]);
  return { label, total: t, missing: m };
}

async function findOrCreatePgdmCourse(collegeId: string) {
  let course = await prisma.course.findFirst({
    where: { collegeId, code: COURSE_CODE },
  });
  if (!course) {
    const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
    course = await prisma.course.create({
      data: {
        collegeId,
        name: COURSE_NAME,
        code: COURSE_CODE,
        active: true,
      },
    });
    console.log(`Created course: ${COURSE_NAME} under ${college.name} (${course.id})`);
  }
  return course;
}

async function runDefaultBackfill() {
  console.log('=== Multi-course backfill (IBMR + PGDM) ===\n');

  let college = await prisma.college.findFirst({ where: { name: COLLEGE_NAME } });
  if (!college) {
    college = await prisma.college.create({
      data: { name: COLLEGE_NAME, active: true },
    });
    console.log(`Created college: ${COLLEGE_NAME} (${college.id})`);
  } else {
    console.log(`Found college: ${COLLEGE_NAME} (${college.id})`);
  }

  const existingCourse = await prisma.course.findFirst({
    where: { collegeId: college.id, code: COURSE_CODE },
  });
  const course = existingCourse ?? (await findOrCreatePgdmCourse(college.id));
  if (existingCourse) {
    console.log(`Found course: ${COURSE_NAME} (${course.id})`);
  }

  const courseId = course.id;
  const collegeId = college.id;

  const updates = await prisma.$transaction([
    prisma.student.updateMany({ where: { courseId: null }, data: { courseId, collegeId } }),
    prisma.group.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.specialization.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.quiz.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.activity.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.reflection.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.assessment.updateMany({ where: { courseId: null }, data: { courseId } }),
    prisma.attendanceSession.updateMany({ where: { courseId: null }, data: { courseId } }),
  ]);

  const labels = [
    'students',
    'groups',
    'specializations',
    'quizzes',
    'activities',
    'reflections',
    'assessments',
    'attendance_sessions',
  ];
  updates.forEach((result, i) => {
    console.log(`Updated ${labels[i]}: ${result.count} rows`);
  });

  await copySystemSettings(courseId);

  return { college, course, collegeId, courseId };
}

async function runPreserveCollegeBackfill() {
  console.log('=== Multi-course backfill (preserve college IDs) ===\n');

  let colleges = await prisma.college.findMany({ orderBy: { name: 'asc' } });

  if (colleges.length === 0) {
    const college = await prisma.college.create({
      data: { name: COLLEGE_NAME, active: true },
    });
    console.log(`No colleges in DB — created ${COLLEGE_NAME} (${college.id})`);
    colleges = [college];
  }

  const courseByCollege = new Map<string, string>();
  for (const college of colleges) {
    const course = await findOrCreatePgdmCourse(college.id);
    courseByCollege.set(college.id, course.id);
    console.log(`College ${college.name}: PGDM course ${course.id}`);
  }

  const studentCounts = await prisma.student.groupBy({
    by: ['collegeId'],
    _count: { id: true },
  });

  let primaryCollegeId = colleges[0]!.id;
  let maxStudents = -1;
  for (const row of studentCounts) {
    if (row.collegeId && row._count.id > maxStudents) {
      maxStudents = row._count.id;
      primaryCollegeId = row.collegeId;
    }
  }

  const primaryCourseId = courseByCollege.get(primaryCollegeId)!;
  const primaryCollege = colleges.find((c) => c.id === primaryCollegeId)!;
  console.log(`\nPrimary college for shared entities: ${primaryCollege.name} (${primaryCollegeId})`);

  let studentsUpdated = 0;
  for (const [collegeId, courseId] of courseByCollege) {
    const result = await prisma.student.updateMany({
      where: { collegeId, courseId: null },
      data: { courseId },
    });
    studentsUpdated += result.count;
  }

  const orphanStudents = await prisma.student.updateMany({
    where: { collegeId: null, courseId: null },
    data: { courseId: primaryCourseId, collegeId: primaryCollegeId },
  });
  studentsUpdated += orphanStudents.count;
  console.log(`Updated students: ${studentsUpdated} rows`);

  const sharedUpdates = await prisma.$transaction([
    prisma.group.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.specialization.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.quiz.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.activity.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.reflection.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.assessment.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
    prisma.attendanceSession.updateMany({ where: { courseId: null }, data: { courseId: primaryCourseId } }),
  ]);

  const sharedLabels = [
    'groups',
    'specializations',
    'quizzes',
    'activities',
    'reflections',
    'assessments',
    'attendance_sessions',
  ];
  sharedUpdates.forEach((result, i) => {
    console.log(`Updated ${sharedLabels[i]}: ${result.count} rows`);
  });

  await copySystemSettings(primaryCourseId);

  return {
    college: primaryCollege,
    course: await prisma.course.findUniqueOrThrow({ where: { id: primaryCourseId } }),
    collegeId: primaryCollegeId,
    courseId: primaryCourseId,
  };
}

async function copySystemSettings(courseId: string) {
  const systemSettings = await prisma.systemSetting.findMany();
  let settingsCopied = 0;
  for (const row of systemSettings) {
    await prisma.courseProgramSetting.upsert({
      where: { courseId_key: { courseId, key: row.key } },
      create: { courseId, key: row.key, value: row.value },
      update: { value: row.value },
    });
    settingsCopied += 1;
  }
  console.log(`Copied system_settings → course_program_settings: ${settingsCopied} keys`);
}

async function verifyBackfill(collegeId: string, courseId: string) {
  const checks: CountRow[] = await Promise.all([
    countMissing(
      'students',
      () => prisma.student.count(),
      () => prisma.student.count({ where: { courseId: null } }),
    ),
    countMissing(
      'groups',
      () => prisma.group.count(),
      () => prisma.group.count({ where: { courseId: null } }),
    ),
    countMissing(
      'specializations',
      () => prisma.specialization.count(),
      () => prisma.specialization.count({ where: { courseId: null } }),
    ),
    countMissing(
      'quizzes',
      () => prisma.quiz.count(),
      () => prisma.quiz.count({ where: { courseId: null } }),
    ),
    countMissing(
      'activities',
      () => prisma.activity.count(),
      () => prisma.activity.count({ where: { courseId: null } }),
    ),
    countMissing(
      'reflections',
      () => prisma.reflection.count(),
      () => prisma.reflection.count({ where: { courseId: null } }),
    ),
    countMissing(
      'assessments',
      () => prisma.assessment.count(),
      () => prisma.assessment.count({ where: { courseId: null } }),
    ),
    countMissing(
      'attendance_sessions',
      () => prisma.attendanceSession.count(),
      () => prisma.attendanceSession.count({ where: { courseId: null } }),
    ),
  ]);

  let studentMismatchCount: number;
  if (preserveCollegeIds) {
    const rows = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS count
      FROM students s
      JOIN courses c ON c.id = s.course_id
      WHERE s.course_id IS NOT NULL
        AND s.college_id IS NOT NULL
        AND c.college_id <> s.college_id
    `;
    studentMismatchCount = Number(rows[0]?.count ?? 0);
  } else {
    studentMismatchCount = await prisma.student.count({
      where: {
        courseId: { not: null },
        OR: [
          { collegeId: { not: collegeId } },
          { course: { collegeId: { not: collegeId } } },
        ],
      },
    });
  }

  const programSettings = await prisma.courseProgramSetting.count({ where: { courseId } });

  console.log('\n=== Verification report ===');
  for (const row of checks) {
    const status = row.missing === 0 ? 'OK' : 'INCOMPLETE';
    console.log(`${row.label}: ${row.total} total, ${row.missing} missing courseId — ${status}`);
  }
  console.log(`course_program_settings for primary PGDM: ${programSettings} keys`);
  console.log(`students with college/course mismatch: ${studentMismatchCount}`);

  const college = await prisma.college.findUnique({ where: { id: collegeId } });
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  console.log(`\nPrimary college: ${college?.name ?? collegeId} (${collegeId})`);
  console.log(`Primary course: ${course?.name ?? COURSE_NAME} (${courseId})`);

  const incomplete = checks.some((c) => c.missing > 0) || studentMismatchCount > 0;
  if (incomplete) {
    console.error('\nBackfill verification FAILED — review missing rows above.');
    process.exitCode = 1;
  } else {
    console.log('\nBackfill verification PASSED.');
  }
}

async function main() {
  const { collegeId, courseId } = preserveCollegeIds
    ? await runPreserveCollegeBackfill()
    : await runDefaultBackfill();

  await verifyBackfill(collegeId, courseId);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
