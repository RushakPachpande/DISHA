import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient, type QuestionType } from '@prisma/client';
import { DEFAULT_SETTINGS } from '../src/lib/settings.js';
import { hashToken, createOpaqueToken } from '../src/lib/auth-sessions.js';

const prisma = new PrismaClient();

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

const SPECIALIZATIONS = ['Marketing', 'Finance', 'Human Resource', 'Operations', 'Business Analytics'];

function dateAt(daysOffset: number, hours: number, minutes = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hours, minutes, 0, 0);
  return d;
}

function dateOnly(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

const SAMPLE_QUESTIONS: { text: string; options: string[]; correct: number | number[]; type?: QuestionType }[] = [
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
    options: ['Leadership can be situational', 'Leaders never delegate', 'Emotional intelligence matters', 'Authority equals leadership'],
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
];

async function createQuiz(opts: {
  name: string;
  dayOffset: number;
  startHour: number;
  cutoffHour: number;
  durationSeconds: number;
  status: 'draft' | 'published' | 'closed';
  released?: boolean;
}) {
  const startsAt = dateAt(opts.dayOffset, opts.startHour);
  const startCutoffAt = dateAt(opts.dayOffset, opts.cutoffHour);
  const quiz = await prisma.quiz.create({
    data: {
      name: opts.name,
      scheduledDate: dateOnly(startsAt),
      startsAt,
      startCutoffAt,
      durationSeconds: opts.durationSeconds,
      status: opts.status,
      questionShuffle: true,
      optionShuffle: true,
      scoreVisible: true,
      answersVisible: false,
      dailyLeaderboardVisible: true,
      overallLeaderboardVisible: true,
      dailyGroupLeaderboardVisible: true,
      overallGroupLeaderboardVisible: true,
      leaderboardReleasedAt: opts.released ? new Date() : null,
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
  return quiz;
}

async function main() {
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
  await prisma.adminUser.deleteMany();
  await prisma.systemSetting.deleteMany();

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.create({ data: { key, value } });
  }

  const passwordHash = await bcrypt.hash('Student@123', 10);
  const adminHash = await bcrypt.hash('Admin@123', 10);

  await prisma.adminUser.create({
    data: {
      email: 'admin@asmedu.org',
      passwordHash: adminHash,
      name: 'ASM Administrator',
    },
  });

  const specs = [];
  for (const name of SPECIALIZATIONS) {
    specs.push(await prisma.specialization.create({ data: { name } }));
  }

  for (const [code, name] of GROUP_NAMES) {
    await prisma.group.create({ data: { code, name, capacity: 8 } });
  }

  await prisma.chairmanVideo.createMany({
    data: [
      { firstNameKey: 'rahul', filename: 'Rahul.mp4' },
      { firstNameKey: 'priya', filename: 'Priya.mp4' },
      { firstNameKey: 'generic', filename: 'generic.mp4' },
    ],
  });

  await prisma.student.create({
    data: {
      email: 'rahul@asm.local',
      phone: '9876500001',
      passwordHash,
      fullName: 'Rahul Sharma',
      specializationId: specs[0]!.id,
      chairmanVideoViewed: true,
      chairmanVideoFilename: 'Rahul.mp4',
      isActive: true,
    },
  });

  await createQuiz({
    name: 'Day 1 — Business Basics',
    dayOffset: -1,
    startHour: 11,
    cutoffHour: 12,
    durationSeconds: 15 * 60,
    status: 'published',
    released: true,
  });
  const today = await createQuiz({
    name: 'Day 2 — Marketing Challenge',
    dayOffset: 0,
    startHour: 0,
    cutoffHour: 23,
    durationSeconds: 15 * 60,
    status: 'published',
    released: false,
  });
  await createQuiz({
    name: 'Day 3 — Leadership Quiz',
    dayOffset: 1,
    startHour: 11,
    cutoffHour: 12,
    durationSeconds: 15 * 60,
    status: 'draft',
  });

  const token = createOpaqueToken();
  const attStart = dateAt(0, 8);
  const attEnd = dateAt(0, 20);
  await prisma.attendanceSession.create({
    data: {
      name: 'PGDM Induction — Day 1',
      date: dateOnly(new Date()),
      startsAt: attStart,
      endsAt: attEnd,
      qrTokenHash: hashToken(token),
      qrExpiresAt: attEnd,
      active: true,
      latitude: DEFAULT_SETTINGS.campusLatitude,
      longitude: DEFAULT_SETTINGS.campusLongitude,
      radiusMeters: DEFAULT_SETTINGS.geofenceRadiusMeters,
    },
  });

  console.log('Seed complete.');
  console.log('Admin:   admin@asm.local / Admin@123');
  console.log('Student: rahul@asm.local / Student@123');
  console.log(`Active attendance token (dev): ${token}`);
  console.log(`Today quiz id: ${today.id}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
