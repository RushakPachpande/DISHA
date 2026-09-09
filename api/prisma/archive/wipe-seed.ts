/**
 * ARCHIVED destructive wipe + seed — NOT registered in npm scripts.
 *
 * DELETES all application data, then recreates a demo catalog + super_admin.
 * Do not run against production or any database with real induction data.
 *
 * Manual run (from api/):
 *   npx tsx prisma/archive/wipe-seed.ts
 *
 * See prisma/archive/README.md
 */
import '../../src/config/load-env.js';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../src/lib/prisma.js';
import { DEFAULT_SETTINGS, seedDefaultSettings } from '../../src/lib/settings.js';
import { combineIstDateTime, istDateOnly, istYmd } from '../../src/lib/ist-date.js';
import { SAMPLE_QUESTIONS } from '../seeds/constants.js';
import { seedGhostStudent } from '../seeds/ghost-student.js';

const PRIMARY_COLLEGE = 'IBMR';
const PRIMARY_COURSE_CODE = 'PGDM';

const CATALOG = [
  {
    name: 'IBMR',
    courses: [
      { code: 'PGDM', name: 'PGDM', withGroups: true, withSpecs: true },
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
      { code: 'MCA', name: 'MCA' },
    ],
  },
  {
    name: 'IIBR',
    courses: [{ code: 'PGDM', name: 'PGDM', withSpecs: true }],
  },
  {
    name: 'IPS',
    courses: [
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
    ],
  },
] as const;

const GROUP_NAMES = [
  ['G01', 'Phoenix'],
  ['G02', 'Titans'],
  ['G03', 'Mavericks'],
  ['G04', 'Warriors'],
  ['G05', 'Spartans'],
  ['G06', 'Avengers'],
  ['G07', 'Pioneers'],
  ['G08', 'Challengers'],
  ['G09', 'Visionaries'],
  ['G10', 'Trailblazers'],
] as const;

const SPECIALIZATIONS = [
  'Business Analytics',
  'Human Resource',
  'International Finance',
  'Marketing',
  'OSCM',
] as const;

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(120, 'Name must be at most 120 characters');
const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required')
  .max(200, 'Email must be at most 200 characters')
  .email('Enter a valid email address')
  .transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(8, 'Password must be at least 8 characters');

function dateAt(daysOffset: number, hours: number, minutes = 0) {
  const base = new Date();
  base.setUTCDate(base.getUTCDate() + daysOffset);
  const ymd = istYmd(base);
  const hm = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return combineIstDateTime(ymd, hm);
}

function dateOnly(d: Date) {
  return istDateOnly(istYmd(d));
}

function assertInteractiveTty() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(
      'Seed requires an interactive terminal (stdin and stdout must be a TTY).\n' +
        'Run from PowerShell, cmd, Terminal, bash, zsh, or similar — not a pipe or non-interactive CI job.',
    );
  }
}

function promptLine(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout, terminal: true });
  return new Promise((resolve, reject) => {
    const onSigInt = () => {
      rl.close();
      reject(new Error('Cancelled'));
    };
    process.once('SIGINT', onSigInt);
    rl.question(question, (answer) => {
      process.removeListener('SIGINT', onSigInt);
      rl.close();
      resolve(answer);
    });
  });
}

/** Hidden password input — works in PowerShell, cmd, bash, zsh, macOS Terminal, etc. */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    assertInteractiveTty();
    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    let settled = false;
    let skippingEscape = false;

    const cleanup = () => {
      stdin.removeListener('data', onData);
      try {
        stdin.setRawMode(wasRaw ?? false);
      } catch {
        // Some hosts ignore setRawMode restore; safe to continue.
      }
      stdin.pause();
    };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      stdout.write('\n');
      fn();
    };

    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (skippingEscape) {
          if ((char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z') || char === '~') {
            skippingEscape = false;
          }
          continue;
        }
        if (char === '\n' || char === '\r' || char === '\u0004') {
          finish(() => resolve(value));
          return;
        }
        if (char === '\u0003') {
          finish(() => {
            reject(new Error('Cancelled'));
          });
          return;
        }
        if (char === '\u0008' || char === '\u007f') {
          if (value.length > 0) value = value.slice(0, -1);
          continue;
        }
        if (char === '\u001b') {
          skippingEscape = true;
          continue;
        }
        if (char >= ' ') value += char;
      }
    };

    stdin.on('data', onData);
  });
}

async function promptValidated<T>(
  label: string,
  read: () => Promise<string>,
  schema: z.ZodType<T>,
): Promise<T> {
  for (;;) {
    const raw = await read();
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const message = parsed.error.issues[0]?.message ?? 'Invalid value';
    console.error(`  ✗ ${message}`);
    console.log(`  (re-enter ${label})`);
  }
}

function nonInteractiveAdminDetails() {
  return {
    name: process.env.SEED_ADMIN_NAME ?? 'DISHA Super Admin',
    email: (process.env.SEED_ADMIN_EMAIL ?? 'admin@disha.local').toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234',
  };
}

async function promptAdminDetails() {
  if (process.env.SEED_NONINTERACTIVE === '1') {
    const admin = nonInteractiveAdminDetails();
    console.log('');
    console.log('DISHA Induction — database seed (non-interactive)');
    console.log(`  Super admin: ${admin.email}`);
    return admin;
  }

  assertInteractiveTty();

  console.log('');
  console.log('DISHA Induction — database seed');
  console.log('This will DELETE all existing data, then create:');
  console.log('  • one super_admin account (you will enter details)');
  console.log('  • colleges IBMR, IIBR, IPS with course catalog');
  console.log('  • PGDM specializations on IBMR + IIBR PGDM');
  console.log(`  • groups under ${PRIMARY_COLLEGE} ${PRIMARY_COURSE_CODE}`);
  console.log('  • per-course program settings');
  console.log(
    `  • one draft Practice Quiz (${PRIMARY_COLLEGE} ${PRIMARY_COURSE_CODE}) with sample questions`,
  );
  console.log('  • one ghost/test student (excluded from reports)');
  console.log('');

  const confirm = (await promptLine('Continue and wipe the database? [y/N]: '))
    .trim()
    .toLowerCase();
  if (confirm !== 'y' && confirm !== 'yes') {
    throw new Error('Seed cancelled');
  }

  console.log('');
  console.log('Super admin account');
  console.log('  Password rules: at least 8 characters (same as the admin app).');
  console.log('');

  const name = await promptValidated('name', () => promptLine('Admin name: '), nameSchema);
  const email = await promptValidated('email', () => promptLine('Admin email: '), emailSchema);

  let password: string;
  for (;;) {
    password = await promptValidated(
      'password',
      () => promptHidden('Admin password: '),
      passwordSchema,
    );
    const confirmPassword = await promptHidden('Confirm password: ');
    if (confirmPassword === password) break;
    console.error('  ✗ Passwords do not match');
    console.log('  (re-enter password)');
  }

  return { name, email, password };
}

async function wipeDatabase() {
  await prisma.assessmentResponse.deleteMany();
  await prisma.assessmentAttempt.deleteMany();
  await prisma.assessmentQuestion.deleteMany();
  await prisma.assessment.deleteMany();
  await prisma.reflectionAnswer.deleteMany();
  await prisma.reflectionSubmission.deleteMany();
  await prisma.reflectionQuestion.deleteMany();
  await prisma.reflection.deleteMany();
  await prisma.individualActivityScore.deleteMany();
  await prisma.groupActivityScore.deleteMany();
  await prisma.activityGroup.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.studentResponse.deleteMany();
  await prisma.quizAttempt.deleteMany();
  await prisma.reattemptGrant.deleteMany();
  await prisma.questionOption.deleteMany();
  await prisma.question.deleteMany();
  await prisma.quiz.deleteMany();
  await prisma.studentDailyPerformance.deleteMany();
  await prisma.groupDailyPerformance.deleteMany();
  await prisma.attendanceRecord.deleteMany();
  await prisma.attendanceQrToken.deleteMany();
  await prisma.attendanceSession.deleteMany();
  await prisma.authSession.deleteMany();
  await prisma.student.deleteMany();
  await prisma.mentorUser.deleteMany();
  await prisma.hodUser.deleteMany();
  await prisma.chairmanUser.deleteMany();
  await prisma.adminUser.deleteMany();
  await prisma.chairmanVideo.deleteMany();
  await prisma.group.deleteMany();
  await prisma.specialization.deleteMany();
  await prisma.courseProgramSetting.deleteMany();
  await prisma.course.deleteMany();
  await prisma.college.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.systemSetting.deleteMany();
}

async function seedCatalog(admin: { name: string; email: string; password: string }) {
  await wipeDatabase();

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.create({ data: { key, value } });
  }

  const passwordHash = await bcrypt.hash(admin.password, 10);
  await prisma.adminUser.create({
    data: {
      email: admin.email,
      passwordHash,
      name: admin.name,
      role: 'super_admin',
    },
  });

  let primaryPgdmCourseId = '';
  const courseSummaries: string[] = [];

  for (const collegeDef of CATALOG) {
    const college = await prisma.college.create({
      data: { name: collegeDef.name, active: true },
    });

    for (const courseDef of collegeDef.courses) {
      const course = await prisma.course.create({
        data: {
          collegeId: college.id,
          name: courseDef.name,
          code: courseDef.code,
          active: true,
        },
      });

      await seedDefaultSettings(course.id);

      if ('withSpecs' in courseDef && courseDef.withSpecs) {
        for (const name of SPECIALIZATIONS) {
          await prisma.specialization.create({ data: { name, courseId: course.id } });
        }
      }

      if ('withGroups' in courseDef && courseDef.withGroups) {
        for (const [code, name] of GROUP_NAMES) {
          await prisma.group.create({ data: { code, name, capacity: 8, courseId: course.id } });
        }
      }

      if (collegeDef.name === PRIMARY_COLLEGE && courseDef.code === PRIMARY_COURSE_CODE) {
        primaryPgdmCourseId = course.id;
      }

      courseSummaries.push(`${collegeDef.name}/${courseDef.code}`);
    }
  }

  if (!primaryPgdmCourseId)
    throw new Error(`${PRIMARY_COLLEGE} ${PRIMARY_COURSE_CODE} course was not created`);

  const startsAt = dateAt(0, 12);
  const endsAt = dateAt(0, 15);
  const quiz = await prisma.quiz.create({
    data: {
      courseId: primaryPgdmCourseId,
      name: 'Practice Quiz',
      scheduledDate: dateOnly(startsAt),
      startsAt,
      endsAt,
      durationSeconds: 15 * 60,
      status: 'draft',
      questionShuffle: true,
      optionShuffle: true,
      scoreVisible: true,
      answersVisible: false,
      dailyLeaderboardVisible: true,
      overallLeaderboardVisible: true,
      dailyGroupLeaderboardVisible: true,
      overallGroupLeaderboardVisible: true,
      countsForGroupLeaderboard: true,
      leaderboardReleasedAt: null,
    },
  });

  for (let i = 0; i < SAMPLE_QUESTIONS.length; i++) {
    const q = SAMPLE_QUESTIONS[i]!;
    const correct = Array.isArray(q.correct) ? q.correct : [q.correct];
    await prisma.question.create({
      data: {
        quizId: quiz.id,
        type: q.type ?? 'single_mcq',
        text: q.text,
        orderIndex: i,
        options: {
          create: q.options.map((text, oi) => ({
            text,
            isCorrect: correct.includes(oi),
            orderIndex: oi,
          })),
        },
      },
    });
  }

  return { quizId: quiz.id, courseSummaries };
}

async function main() {
  const admin = await promptAdminDetails();
  console.log('');
  console.log('Seeding…');
  const { quizId, courseSummaries } = await seedCatalog(admin);
  await seedGhostStudent();
  console.log('');
  console.log('Seed complete.');
  console.log(`Super admin: ${admin.email} (${admin.name})`);
  console.log(`Courses: ${courseSummaries.join(', ')}`);
  console.log(`Groups: ${GROUP_NAMES.length} under ${PRIMARY_COLLEGE} ${PRIMARY_COURSE_CODE}`);
  console.log(`PGDM specializations: ${SPECIALIZATIONS.join(', ')}`);
  console.log(`Practice Quiz: ${quizId} (draft, ${SAMPLE_QUESTIONS.length} questions)`);
  console.log(
    'Ghost student seeded (excluded from reports; credentials from GHOST_STUDENT_EMAIL / GHOST_STUDENT_PASSWORD)',
  );
}

main()
  .catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
