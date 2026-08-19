import '../src/config/load-env.js';
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import bcrypt from 'bcryptjs';
import type { QuestionType } from '../src/generated/prisma/client.js';
import { z } from 'zod';
import { prisma } from '../src/lib/prisma.js';
import { DEFAULT_SETTINGS } from '../src/lib/settings.js';
import { combineIstDateTime, istDateOnly, istYmd } from '../src/lib/ist-date.js';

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

const SAMPLE_QUESTIONS: {
  text: string;
  options: string[];
  correct: number | number[];
  type?: QuestionType;
}[] = [
  {
    text: 'Which of the following is a core function of marketing?',
    options: ['Recruitment', 'Market research', 'Payroll', 'Auditing'],
    correct: 1,
  },
  {
    text: 'SWOT analysis includes which pair of internal factors?',
    options: ['Strengths and Weaknesses', 'Opportunities and Threats', 'Price and Place', 'Vision and Mission'],
    correct: 0,
  },
  {
    text: 'Which statements about leadership are true? (Select all that apply)',
    options: [
      'Leadership can be situational',
      'Leaders never delegate',
      'Emotional intelligence matters',
      'Authority equals leadership',
    ],
    correct: [0, 2],
    type: 'multiple_mcq',
  },
  {
    text: 'GDP stands for:',
    options: ['Gross Domestic Product', 'General Development Plan', 'Global Debt Position', 'Gross Departmental Profit'],
    correct: 0,
  },
  {
    text: 'A break-even point is where:',
    options: ['Profit is maximized', 'Total revenue equals total cost', 'Fixed cost is zero', 'Demand is infinite'],
    correct: 1,
  },
  {
    text: 'Which of these are elements of the marketing mix? (Select all that apply)',
    options: ['Product', 'Price', 'Payroll', 'Promotion'],
    correct: [0, 1, 3],
    type: 'multiple_mcq',
  },
  {
    text: 'Maslow’s hierarchy places which need at the base?',
    options: ['Esteem', 'Self-actualization', 'Physiological', 'Belonging'],
    correct: 2,
  },
  {
    text: 'In operations, JIT stands for:',
    options: ['Just In Time', 'Job In Transit', 'Joint Inventory Track', 'Junior Internal Transfer'],
    correct: 0,
  },
  {
    text: 'Which financial statement shows assets and liabilities?',
    options: ['Income statement', 'Balance sheet', 'Cash budget', 'Sales forecast'],
    correct: 1,
  },
  {
    text: 'Porter’s Five Forces is used to analyse:',
    options: ['Employee morale', 'Industry competition', 'Tax compliance', 'Warehouse layout'],
    correct: 1,
  },
  {
    text: 'Which of these are typical HR functions? (Select all that apply)',
    options: ['Recruitment', 'Training', 'Hedging', 'Performance appraisal'],
    correct: [0, 1, 3],
    type: 'multiple_mcq',
  },
  {
    text: 'A KPI is best described as a:',
    options: ['Legal clause', 'Performance metric', 'Vendor contract', 'Warehouse bin'],
    correct: 1,
  },
];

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

async function promptAdminDetails() {
  assertInteractiveTty();

  console.log('');
  console.log('PGDM Induction — database seed');
  console.log('This will DELETE all existing data, then create:');
  console.log('  • one admin account (you will enter details)');
  console.log('  • 10 groups, 5 specializations, default settings');
  console.log('  • one draft Practice Quiz with sample questions');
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

async function seedCatalog(admin: { name: string; email: string; password: string }) {
  await prisma.studentResponse.deleteMany();
  await prisma.quizAttempt.deleteMany();
  await prisma.reattemptGrant.deleteMany();
  await prisma.attendanceRecord.deleteMany();
  await prisma.attendanceSession.deleteMany();
  await prisma.questionOption.deleteMany();
  await prisma.question.deleteMany();
  await prisma.quiz.deleteMany();
  await prisma.authSession.deleteMany();
  await prisma.student.deleteMany();
  await prisma.chairmanVideo.deleteMany();
  await prisma.group.deleteMany();
  await prisma.specialization.deleteMany();
  await prisma.college.deleteMany();
  await prisma.adminUser.deleteMany();
  await prisma.systemSetting.deleteMany();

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

  for (const name of SPECIALIZATIONS) {
    await prisma.specialization.create({ data: { name } });
  }

  for (const [code, name] of GROUP_NAMES) {
    await prisma.group.create({ data: { code, name, capacity: 8 } });
  }

  const startsAt = dateAt(0, 12);
  const endsAt = dateAt(0, 15);
  const quiz = await prisma.quiz.create({
    data: {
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
  console.log('');
  console.log('Seed complete.');
  console.log(`Admin: ${admin.email} (${admin.name})`);
  console.log(`Groups: ${GROUP_NAMES.length}`);
  console.log(`Specializations: ${SPECIALIZATIONS.join(', ')}`);
  console.log(`Practice Quiz: ${quizId} (draft, ${SAMPLE_QUESTIONS.length} questions)`);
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
