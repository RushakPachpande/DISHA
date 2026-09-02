import '../src/config/load-env.js';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../src/lib/prisma.js';
import { DEFAULT_SETTINGS, seedDefaultSettings } from '../src/lib/settings.js';
import { combineIstDateTime, istDateOnly, istYmd } from '../src/lib/ist-date.js';
import { SAMPLE_QUESTIONS } from './seeds/constants.js';
import { seedGhostStudent } from './seeds/ghost-student.js';

const COLLEGE_NAME = 'ASM';

const COURSES = [
  { code: 'PGDM', name: 'PGDM', groupCount: 10 },
  { code: 'MBA', name: 'MBA', groupCount: 5 },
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

const nameSchema = z.string().trim().min(1, 'Name is required').max(120, 'Name must be at most 120 characters');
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
    name: process.env.SEED_ADMIN_NAME ?? 'DISHA Admin',
    email: (process.env.SEED_ADMIN_EMAIL ?? 'admin@disha.local').toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234',
  };
}

async function promptAdminDetails() {
  if (process.env.SEED_NONINTERACTIVE === '1') {
    const admin = nonInteractiveAdminDetails();
    console.log('');
    console.log('DISHA Induction — database seed (non-interactive)');
    console.log(`  Admin: ${admin.email}`);
    return admin;
  }

  assertInteractiveTty();

  console.log('');
  console.log('DISHA Induction — database seed');
  console.log('This will DELETE all existing data, then create:');
  console.log('  • one admin account (you will enter details)');
  console.log(`  • college ${COLLEGE_NAME} with PGDM + MBA courses`);
  console.log('  • scoped groups, specializations, and settings per course');
  console.log('  • one draft Practice Quiz (PGDM) with sample questions');
  console.log('  • one ghost/test student (excluded from reports)');
  console.log('');

  const confirm = (await promptLine('Continue and wipe the database? [y/N]: ')).trim().toLowerCase();
  if (confirm !== 'y' && confirm !== 'yes') {
    throw new Error('Seed cancelled');
  }

  console.log('');
  console.log('Admin account');
  console.log('  Password rules: at least 8 characters (same as the admin app).');
  console.log('');

  const name = await promptValidated('name', () => promptLine('Admin name: '), nameSchema);
  const email = await promptValidated('email', () => promptLine('Admin email: '), emailSchema);

  let password: string;
  for (;;) {
    password = await promptValidated('password', () => promptHidden('Admin password: '), passwordSchema);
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
    },
  });

  const college = await prisma.college.create({
    data: { name: COLLEGE_NAME, active: true },
  });

  let pgdmCourseId = '';
  for (const courseDef of COURSES) {
    const course = await prisma.course.create({
      data: {
        collegeId: college.id,
        name: courseDef.name,
        code: courseDef.code,
        active: true,
      },
    });
    if (courseDef.code === 'PGDM') pgdmCourseId = course.id;
    await seedDefaultSettings(course.id);
    for (const name of SPECIALIZATIONS) {
      await prisma.specialization.create({ data: { name, courseId: course.id } });
    }
    for (let i = 0; i < courseDef.groupCount; i += 1) {
      const [code, name] = GROUP_NAMES[i]!;
      await prisma.group.create({ data: { code, name, capacity: 8, courseId: course.id } });
    }
  }

  if (!pgdmCourseId) throw new Error('PGDM course was not created');

  const startsAt = dateAt(0, 12);
  const endsAt = dateAt(0, 15);
  const quiz = await prisma.quiz.create({
    data: {
      courseId: pgdmCourseId,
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

  return quiz.id;
}

async function main() {
  const admin = await promptAdminDetails();
  console.log('');
  console.log('Seeding…');
  const quizId = await seedCatalog(admin);
  await seedGhostStudent();
  console.log('');
  console.log('Seed complete.');
  console.log(`Admin: ${admin.email} (${admin.name})`);
  console.log(`College: ${COLLEGE_NAME} (PGDM + MBA)`);
  console.log(`Groups: ${COURSES[0].groupCount} per PGDM, ${COURSES[1].groupCount} per MBA`);
  console.log(`Specializations: ${SPECIALIZATIONS.join(', ')}`);
  console.log(`Practice Quiz: ${quizId} (draft, ${SAMPLE_QUESTIONS.length} questions)`);
  console.log('Ghost student seeded (excluded from reports; credentials from GHOST_STUDENT_EMAIL / GHOST_STUDENT_PASSWORD)');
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
