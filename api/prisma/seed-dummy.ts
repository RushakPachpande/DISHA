import '../src/config/load-env.js';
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

/** Uneven occupancy — not every group is full. */
const GROUP_SIZES = [8, 8, 8, 7, 7, 7, 6, 6, 6, 5] as const;

/** Distinct daily (today) group totals so all 10 groups get unique ranks. */
const TODAY_GROUP_TOTALS = [78, 71, 64, 58, 52, 47, 41, 36, 31, 26] as const;

/** Distinct yesterday totals; combined with today they stay unique overall. */
const YESTERDAY_GROUP_TOTALS = [70, 67, 73, 55, 60, 44, 49, 32, 38, 22] as const;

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
  'Ankit',
  'Divya',
  'Harsh',
  'Nisha',
  'Varun',
  'Shreya',
  'Nikhil',
  'Tanvi',
  'Kunal',
  'Riya',
  'Manish',
  'Aishwarya',
  'Deepak',
  'Sanya',
  'Yash',
  'Ishita',
  'Rajesh',
  'Kritika',
  'Sameer',
  'Aditi',
  'Gaurav',
  'Nandini',
  'Abhishek',
  'Simran',
  'Vivek',
  'Anjali',
  'Mohit',
  'Khushi',
  'Tarun',
  'Palak',
  'Akash',
  'Trisha',
  'Rishi',
  'Diya',
  'Saurabh',
  'Megha',
  'Pranav',
  'Swati',
  'Nitin',
  'Avni',
  'Dhruv',
  'Rhea',
  'Ashish',
  'Snehal',
  'Karthik',
  'Bhavya',
  'Jay',
  'Esha',
  'Parth',
  'Mansi',
  'Dev',
  'Sanjana',
  'Om',
  'Ira',
  'Aryan',
  'Myra',
  'Kabir',
  'Anvi',
  'Reyansh',
  'Sara',
  'Vivaan',
  'Kiara',
  'Ishaan',
  'Anika',
] as const;

const LAST_NAMES = [
  'Sharma',
  'Patel',
  'Kumar',
  'Singh',
  'Joshi',
  'Nair',
  'Reddy',
  'Gupta',
  'Iyer',
  'Mehta',
  'Desai',
  'Banerjee',
  'Chatterjee',
  'Rao',
  'Pillai',
  'Kapoor',
  'Malhotra',
  'Agarwal',
  'Jain',
  'Chopra',
  'Bose',
  'Menon',
  'Kulkarni',
  'Verma',
  'Saxena',
  'Bhat',
  'Mishra',
  'Pandey',
  'Chawla',
  'Khanna',
  'Bhatt',
  'Trivedi',
  'Hegde',
  'Shetty',
  'Naidu',
  'Ghosh',
  'Das',
  'Roy',
  'Sinha',
  'Tiwari',
] as const;

const LOGIN_EMAILS: Record<string, string> = {
  'Rahul Sharma': 'rahul@asm.local',
  'Priya Patel': 'priya@asm.local',
  'Amit Kumar': 'amit@asm.local',
};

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

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function uniqueFullName(index: number) {
  const first = FIRST_NAMES[index]!;
  const last = LAST_NAMES[index % LAST_NAMES.length]!;
  return `${first} ${last}`;
}

function emailFromName(fullName: string, used: Set<string>) {
  const preset = LOGIN_EMAILS[fullName];
  if (preset) {
    used.add(preset);
    return preset;
  }
  const slug = fullName
    .toLowerCase()
    .replace(/[^a-z]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  let email = `${slug}@asm.local`;
  let n = 2;
  while (used.has(email)) {
    email = `${slug}${n}@asm.local`;
    n += 1;
  }
  used.add(email);
  return email;
}

/** Split `total` into `count` integers in 0..max, with light variation. */
function distributeScores(count: number, total: number, max: number, rng: () => number): number[] {
  if (count <= 0) return [];
  const capped = Math.max(0, Math.min(total, count * max));
  const scores = Array.from({ length: count }, () => 0);
  let remaining = capped;
  const base = Math.floor(capped / count);
  for (let i = 0; i < count; i++) scores[i] = Math.min(max, base);
  remaining = capped - scores.reduce((a, b) => a + b, 0);

  let guard = 0;
  while (remaining > 0 && guard++ < 20_000) {
    const i = Math.floor(rng() * count);
    if (scores[i]! < max) {
      scores[i]! += 1;
      remaining -= 1;
    }
  }
  for (let i = 0; remaining > 0 && i < count; i++) {
    const room = max - scores[i]!;
    if (room <= 0) continue;
    const add = Math.min(room, remaining);
    scores[i]! += add;
    remaining -= add;
  }
  return scores;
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

async function createQuiz(opts: {
  name: string;
  scheduledDate: Date;
  startsAt: Date;
  endsAt: Date;
  durationSeconds: number;
  status: 'draft' | 'published' | 'closed';
  releasedAt?: Date | null;
}) {
  const quiz = await prisma.quiz.create({
    data: {
      name: opts.name,
      scheduledDate: dateOnly(opts.scheduledDate),
      startsAt: opts.startsAt,
      endsAt: opts.endsAt,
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
      leaderboardReleasedAt: opts.releasedAt ?? null,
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

type QuizQuestion = {
  id: string;
  options: { id: string; isCorrect: boolean }[];
};

async function seedAttempt(opts: {
  studentId: string;
  quizId: string;
  questions: QuizQuestion[];
  score: number;
  startedAt: Date;
  durationSeconds: number;
}) {
  const { questions, score } = opts;
  const questionOrder = questions.map((q) => q.id);
  const optionOrders: Record<string, string[]> = {};
  for (const q of questions) optionOrders[q.id] = q.options.map((o) => o.id);

  const elapsedMs = (4 * 60 + (score % 7) * 45) * 1000;
  const submittedAt = new Date(opts.startedAt.getTime() + elapsedMs);

  const attempt = await prisma.quizAttempt.create({
    data: {
      studentId: opts.studentId,
      quizId: opts.quizId,
      startedAt: opts.startedAt,
      deadlineAt: new Date(opts.startedAt.getTime() + opts.durationSeconds * 1000),
      submittedAt,
      status: 'submitted',
      score,
      maxScore: questions.length,
      isAuthoritative: true,
      questionOrder,
      optionOrders,
    },
  });

  const responses = questions.map((q, qi) => {
    const correct = q.options.filter((o) => o.isCorrect).map((o) => o.id);
    const pickCorrect = qi < score;
    const selected = pickCorrect
      ? correct
      : [q.options.find((o) => !o.isCorrect)?.id ?? q.options[0]!.id];
    return {
      attemptId: attempt.id,
      questionId: q.id,
      selectedOptionIds: selected,
      isCorrect: pickCorrect,
      marks: pickCorrect ? 1 : 0,
    };
  });
  await prisma.studentResponse.createMany({ data: responses });
}

type PlannedStudent = {
  fullName: string;
  email: string;
  phone: string;
  firstName: string;
  groupIndex: number | null;
  specializationIndex: number;
  isActive: boolean;
  yesterdayScore: number | null;
  todayScore: number | null;
};

function planStudents(): PlannedStudent[] {
  const usedEmails = new Set<string>();
  const maxScore = SAMPLE_QUESTIONS.length;
  let nameIndex = 0;
  let phone = 9876500001;

  const nextIdentity = () => {
    const fullName = uniqueFullName(nameIndex++);
    return {
      fullName,
      email: emailFromName(fullName, usedEmails),
      phone: String(phone++),
      firstName: fullName.split(' ')[0]!,
    };
  };

  const byGroup: ReturnType<typeof nextIdentity>[][] = GROUP_SIZES.map(() => []);

  // Login accounts in three different groups (Phoenix / Titans / Mavericks).
  for (let g = 0; g < 3; g++) {
    byGroup[g]!.push(nextIdentity());
  }

  for (let g = 0; g < GROUP_SIZES.length; g++) {
    while (byGroup[g]!.length < GROUP_SIZES[g]!) {
      byGroup[g]!.push(nextIdentity());
    }
  }

  const planned: PlannedStudent[] = [];
  for (let g = 0; g < GROUP_SIZES.length; g++) {
    const members = byGroup[g]!;
    const todayScores = distributeScores(members.length, TODAY_GROUP_TOTALS[g]!, maxScore, mulberry32(2026 + g * 97));
    const ydayScores = distributeScores(
      members.length,
      YESTERDAY_GROUP_TOTALS[g]!,
      maxScore,
      mulberry32(404 + g * 13),
    );
    const todaySum = todayScores.reduce((a, b) => a + b, 0);
    const ydaySum = ydayScores.reduce((a, b) => a + b, 0);
    if (todaySum !== TODAY_GROUP_TOTALS[g] || ydaySum !== YESTERDAY_GROUP_TOTALS[g]) {
      throw new Error(`Group ${g} score totals drifted (today ${todaySum}, yesterday ${ydaySum})`);
    }

    for (let i = 0; i < members.length; i++) {
      const person = members[i]!;
      planned.push({
        ...person,
        groupIndex: g,
        specializationIndex: (g + i) % SPECIALIZATIONS.length,
        isActive: true,
        yesterdayScore: ydayScores[i]!,
        todayScore: todayScores[i]!,
      });
    }
  }

  for (let i = 0; i < 2; i++) {
    const person = nextIdentity();
    planned.push({
      ...person,
      groupIndex: null,
      specializationIndex: i % SPECIALIZATIONS.length,
      isActive: true,
      yesterdayScore: i === 0 ? 8 : null,
      todayScore: i === 0 ? 6 : null,
    });
  }

  const inactive = nextIdentity();
  planned.push({
    ...inactive,
    groupIndex: 9,
    specializationIndex: 0,
    isActive: false,
    yesterdayScore: null,
    todayScore: null,
  });

  const names = planned.map((s) => s.fullName);
  if (new Set(names).size !== names.length) {
    throw new Error('Dummy seed produced duplicate student names');
  }

  return planned;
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

  const planned = planStudents();
  const created = [];
  for (const row of planned) {
    const student = await prisma.student.create({
      data: {
        email: row.email,
        phone: row.phone,
        passwordHash,
        fullName: row.fullName,
        specializationId: specs[row.specializationIndex]!.id,
        groupId: row.groupIndex === null ? null : groups[row.groupIndex]!.id,
        groupSelectionLocked: row.groupIndex !== null,
        groupSelectedAt: row.groupIndex === null ? null : dateAt(-3, 10),
        chairmanVideoViewed: row.isActive,
        chairmanVideoFilename:
          row.firstName.toLowerCase() === 'rahul'
            ? 'Rahul.mp4'
            : row.firstName.toLowerCase() === 'priya'
              ? 'Priya.mp4'
              : 'generic.mp4',
        isActive: row.isActive,
      },
    });
    created.push({ ...row, id: student.id });
  }

  const yesterday = await createQuiz({
    name: 'Day 1 — Business Basics',
    scheduledDate: dateAt(-1, 0),
    startsAt: dateAt(-1, 11),
    endsAt: dateAt(-1, 12),
    durationSeconds: 15 * 60,
    status: 'published',
    releasedAt: dateAt(-1, 12, 5),
  });

  const now = new Date();
  const today = await createQuiz({
    name: 'Day 2 — Marketing Challenge',
    scheduledDate: now,
    startsAt: new Date(now.getTime() - 4 * 60 * 60 * 1000),
    endsAt: new Date(now.getTime() - 60 * 60 * 1000),
    durationSeconds: 15 * 60,
    status: 'published',
    releasedAt: new Date(now.getTime() - 30 * 60 * 1000),
  });

  await createQuiz({
    name: 'Day 3 — Leadership Quiz',
    scheduledDate: dateAt(1, 0),
    startsAt: dateAt(1, 11),
    endsAt: dateAt(1, 12),
    durationSeconds: 15 * 60,
    status: 'draft',
  });

  const [yQuestions, tQuestions] = await Promise.all([
    prisma.question.findMany({
      where: { quizId: yesterday.id },
      include: { options: true },
      orderBy: { orderIndex: 'asc' },
    }),
    prisma.question.findMany({
      where: { quizId: today.id },
      include: { options: true },
      orderBy: { orderIndex: 'asc' },
    }),
  ]);

  for (let i = 0; i < created.length; i++) {
    const student = created[i]!;
    if (!student.isActive) continue;

    if (student.yesterdayScore !== null) {
      await seedAttempt({
        studentId: student.id,
        quizId: yesterday.id,
        questions: yQuestions,
        score: student.yesterdayScore,
        startedAt: dateAt(-1, 11, 3 + (i % 25)),
        durationSeconds: 15 * 60,
      });
    }

    if (student.todayScore !== null) {
      await seedAttempt({
        studentId: student.id,
        quizId: today.id,
        questions: tQuestions,
        score: student.todayScore,
        startedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000 + i * 90_000),
        durationSeconds: 15 * 60,
      });
    }
  }

  const day1Token = createOpaqueToken();
  const day1Session = await prisma.attendanceSession.create({
    data: {
      name: 'PGDM Induction — Day 1',
      date: dateOnly(dateAt(-1, 0)),
      startsAt: dateAt(-1, 8),
      endsAt: dateAt(-1, 18),
      qrTokenHash: hashToken(day1Token),
      qrExpiresAt: dateAt(-1, 18),
      active: false,
      latitude: DEFAULT_SETTINGS.campusLatitude,
      longitude: DEFAULT_SETTINGS.campusLongitude,
      radiusMeters: DEFAULT_SETTINGS.geofenceRadiusMeters,
    },
  });

  const day2Token = createOpaqueToken();
  const day2Session = await prisma.attendanceSession.create({
    data: {
      name: 'PGDM Induction — Day 2',
      date: dateOnly(now),
      startsAt: dateAt(0, 8),
      endsAt: dateAt(0, 20),
      qrTokenHash: hashToken(day2Token),
      qrExpiresAt: dateAt(0, 20),
      active: true,
      latitude: DEFAULT_SETTINGS.campusLatitude,
      longitude: DEFAULT_SETTINGS.campusLongitude,
      radiusMeters: DEFAULT_SETTINGS.geofenceRadiusMeters,
    },
  });

  const attendanceRows = [];
  for (let i = 0; i < created.length; i++) {
    const student = created[i]!;
    if (!student.isActive) continue;
    const presentDay1 = i % 11 !== 0;
    const presentDay2 = i % 7 !== 0;
    if (presentDay1) {
      attendanceRows.push({
        studentId: student.id,
        sessionId: day1Session.id,
        latitude: DEFAULT_SETTINGS.campusLatitude,
        longitude: DEFAULT_SETTINGS.campusLongitude,
        accuracy: 8 + (i % 10),
        distanceMeters: 5 + (i % 20),
        status: 'present' as const,
      });
    }
    if (presentDay2) {
      attendanceRows.push({
        studentId: student.id,
        sessionId: day2Session.id,
        latitude: DEFAULT_SETTINGS.campusLatitude,
        longitude: DEFAULT_SETTINGS.campusLongitude,
        accuracy: 10 + (i % 8),
        distanceMeters: 6 + (i % 18),
        status: 'present' as const,
      });
    }
  }
  await prisma.attendanceRecord.createMany({ data: attendanceRows });

  const activeGrouped = created.filter((s) => s.isActive && s.groupIndex !== null).length;
  const uniqueNames = new Set(created.map((s) => s.fullName)).size;

  console.log('Dummy seed complete.');
  console.log(`Students: ${created.length} (${uniqueNames} unique names, ${activeGrouped} in groups, 2 unassigned, 1 inactive)`);
  console.log('Groups:   10 active, uneven size, distinct daily + overall totals');
  console.log('Quizzes:  Day 1 + Day 2 released with attempts; Day 3 draft');
  console.log('Admin:    admin@asm.local / Admin@123');
  console.log('Student:  rahul@asm.local / Student@123');
  console.log('          priya@asm.local / Student@123');
  console.log('          amit@asm.local  / Student@123');
  console.log(`Active attendance token (dev): ${day2Token}`);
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
