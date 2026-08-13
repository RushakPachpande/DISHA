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

const FIRST_NAMES = [
  'Rahul',
  'Priya',
  'Amit',
  'Sneha',
  'Arjun',
  'Neha',
  'Vikram',
  'Ananya',
  'Karan',
  'Isha',
  'Rohit',
  'Meera',
  'Siddharth',
  'Pooja',
  'Aditya',
  'Kavya',
];

const LAST_NAMES = ['Sharma', 'Patel', 'Kumar', 'Singh', 'Joshi', 'Nair', 'Reddy', 'Gupta'];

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
      email: 'admin@asm.local',
      passwordHash: adminHash,
      name: 'ASM Administrator',
    },
  });

  const specs = [];
  for (const name of SPECIALIZATIONS) {
    specs.push(await prisma.specialization.create({ data: { name } }));
  }

  const groups = [];
  for (const [code, name] of GROUP_NAMES) {
    groups.push(await prisma.group.create({ data: { code, name, capacity: 8 } }));
  }

  await prisma.chairmanVideo.createMany({
    data: [
      { firstNameKey: 'rahul', filename: 'Rahul.mp4' },
      { firstNameKey: 'priya', filename: 'Priya.mp4' },
      { firstNameKey: 'generic', filename: 'generic.mp4' },
    ],
  });

  const named = [
    { fullName: 'Rahul Sharma', email: 'rahul@asm.local', phone: '9876500001' },
    { fullName: 'Priya Patel', email: 'priya@asm.local', phone: '9876500002' },
    { fullName: 'Amit Kumar', email: 'amit@asm.local', phone: '9876500003' },
  ];

  const students = [];
  let phone = 9876510000;
  for (let g = 0; g < groups.length; g++) {
    for (let i = 0; i < 8; i++) {
      const idx = g * 8 + i;
      const namedRow = named[idx];
      const first = namedRow ? namedRow.fullName.split(' ')[0]! : FIRST_NAMES[idx % FIRST_NAMES.length]!;
      const last = namedRow ? namedRow.fullName.split(' ').slice(1).join(' ') : LAST_NAMES[idx % LAST_NAMES.length]!;
      const fullName = namedRow?.fullName ?? `${first} ${last}`;
      const email = namedRow?.email ?? `student.g${String(g + 1).padStart(2, '0')}.${i + 1}@asm.local`;
      const mobile = namedRow?.phone ?? String(phone++);
      const created = await prisma.student.create({
        data: {
          email,
          phone: mobile,
          passwordHash,
          fullName,
          specializationId: specs[idx % specs.length]!.id,
          groupId: groups[g]!.id,
          groupSelectionLocked: true,
          groupSelectedAt: new Date(),
          chairmanVideoViewed: true,
          chairmanVideoFilename: first.toLowerCase() === 'rahul' ? 'Rahul.mp4' : 'generic.mp4',
          isActive: true,
        },
      });
      students.push(created);
    }
  }

  const yesterday = await createQuiz({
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

  const yQuestions = await prisma.question.findMany({
    where: { quizId: yesterday.id },
    include: { options: true },
    orderBy: { orderIndex: 'asc' },
  });

  for (const student of students) {
    const score = 3 + (student.email.charCodeAt(0) + student.phone.charCodeAt(7)) % 6;
    const startedAt = dateAt(-1, 11, 5);
    const questionOrder = yQuestions.map((q) => q.id);
    const optionOrders: Record<string, string[]> = {};
    for (const q of yQuestions) optionOrders[q.id] = q.options.map((o) => o.id);

    const attempt = await prisma.quizAttempt.create({
      data: {
        studentId: student.id,
        quizId: yesterday.id,
        startedAt,
        deadlineAt: new Date(startedAt.getTime() + 15 * 60 * 1000),
        submittedAt: new Date(startedAt.getTime() + 8 * 60 * 1000),
        status: 'submitted',
        score,
        maxScore: yQuestions.length,
        isAuthoritative: true,
        questionOrder,
        optionOrders,
      },
    });

    for (let qi = 0; qi < yQuestions.length; qi++) {
      const q = yQuestions[qi]!;
      const correct = q.options.filter((o) => o.isCorrect).map((o) => o.id);
      const pickCorrect = qi < score;
      const selected = pickCorrect ? correct : [q.options.find((o) => !o.isCorrect)?.id ?? q.options[0]!.id];
      await prisma.studentResponse.create({
        data: {
          attemptId: attempt.id,
          questionId: q.id,
          selectedOptionIds: selected,
          isCorrect: pickCorrect,
          marks: pickCorrect ? 1 : 0,
        },
      });
    }
  }

  const token = createOpaqueToken();
  const attStart = dateAt(0, 8);
  const attEnd = dateAt(0, 20);
  const session = await prisma.attendanceSession.create({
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

  for (const student of students.slice(0, 40)) {
    await prisma.attendanceRecord.create({
      data: {
        studentId: student.id,
        sessionId: session.id,
        latitude: DEFAULT_SETTINGS.campusLatitude,
        longitude: DEFAULT_SETTINGS.campusLongitude,
        accuracy: 12,
        distanceMeters: 8,
        status: 'present',
      },
    });
  }

  console.log('Seed complete.');
  console.log('Admin:   admin@asm.local / Admin@123');
  console.log('Student: rahul@asm.local / Student@123');
  console.log('         priya@asm.local / Student@123');
  console.log('         amit@asm.local  / Student@123');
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
