import { prisma } from '../../src/lib/prisma.js';
import { combineIstDateTime, istDateOnly, istHm, istYmd } from '../../src/lib/ist-date.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

export const ENNEAGRAM_ASSESSMENT_NAME = 'Enneagram';
const DURATION_SECONDS = 20 * 60;
const WINDOW_MINUTES = 8 * 60;

const SETS: { setKey: string; statements: string[] }[] = [
  {
    setKey: 'SET I',
    statements: [
      'I put a lot of efforts into correcting my faults.',
      'Many people depend on my help and generosity.',
      'I am constantly working hard.',
      'Most people do not appreciate the real beauty of life.',
      'I tend to keep my feelings to myself.',
      'I am basically a middle-of-the-road person.',
      'I seem to be less suspicious of people and their motives than other people are.',
      'I am very good at standing up and fighting for what I want.',
      'Most people get worked up over things.',
    ],
  },
  {
    setKey: 'SET II',
    statements: [
      'I am often concerned about the fact that things are not the way they should be.',
      'I take more pride in the way I serve others than in anything else.',
      'I like to work as a part of a team and I make a good team member.',
      'I have a compulsive nostalgia for my past.',
      'I hold on to what I have and collect items I might need to use some day.',
      'Loyalty to a group is very important for me.',
      'There are very few things in life which I cannot enjoy.',
      "I spot others' weak points quickly, and will exploit them if provoked.",
      'Most things in life are not worth getting upset about.',
    ],
  },
  {
    setKey: 'SET III',
    statements: [
      'I hate to waste time.',
      "I need to feel important in other people's lives, I like people to need me.",
      'I identify myself with professionalism.',
      'I try to look casual and natural.',
      'I am not good at engaging in small talk.',
      'I find it very difficult to go against authority.',
      'Things always workout for the Best.',
      'I find it easy to express my dissatisfaction with things.',
      'I am usually peaceful and calm.',
    ],
  },
  {
    setKey: 'SET IV',
    statements: [
      'I often blame myself for not doing better.',
      'Many people feel close to me.',
      'Being able to get things organized and accomplished seems to come to me naturally.',
      'I have always been attracted to symbolism.',
      'I like to synthesize and put together different ideas.',
      'Before making a decision, I get additional information to make sure I am well prepared.',
      'I wish other people are more light hearted about things.',
      'I am not afraid to confront other people.',
      'I like time to do just nothing.',
    ],
  },
  {
    setKey: 'SET V',
    statements: [
      'I often the smallest flaw ruins every thing for me.',
      'I regularly compliment other people.',
      'Success means a lot to me.',
      'People do not feel as deeply as I do.',
      'My mind goes blank when I am embarrassed or some one asks how I feel right now.',
      'I take long time to makeup my mind because I need to explore all options fully.',
      'I like other people to see me happy.',
      'I enjoy exercise power.',
      'I am an extremely easy going person.',
    ],
  },
  {
    setKey: 'SET VI',
    statements: [
      'I have trouble relaxing and being playful.',
      'I like to help people when I see they are in trouble or are in embarrassing situations.',
      'I like to set clear goals and to know where I stand on the way towards those goals.',
      'Other people often lack capacity to understand how I feel.',
      'I need a lot of private time and space.',
      'I often wonder if I am brave enough to do what must be done.',
      'I usually look on the brighter side of things and not at the negative side.',
      'I have a sense of where the power resides in a group.',
      'I cannot remember the last time I had trouble sleeping.',
    ],
  },
  {
    setKey: 'SET VII',
    statements: [
      'I have critical thoughts and these may be directed against me or others.',
      'I am almost compelled to help other people, whether or not I feel like it.',
      'I like progress charts, grades and other indications of how I am doing.',
      'I like to do things properly and with style.',
      'I let others to take the initiative.',
      'I am often plagued by doubt.',
      'I like almost every one I meet.',
      'I am an aggressive, self assertive person.',
      'While there are some differences, I feel most people are pretty much the same.',
    ],
  },
  {
    setKey: 'SET VIII',
    statements: [
      'I seem to worry more than other people.',
      'People often come to me for comfort and advice.',
      'I am envied by other people for how much work I get done.',
      'My environment is very important to me.',
      "I don't feel I need many things.",
      'I tend to look for guidance from people I trust.',
      'I am a very optimistic person.',
      'I enjoy being in a position of authority.',
      'I avoid conflicts rather than face them.',
    ],
  },
  {
    setKey: 'SET IX',
    statements: [
      'I feel compelled to be honest.',
      "I often feel over burdened by other's dependence on me.",
      'Projecting a successful image is very important to me.',
      'I like theatre very much and dream of being on the stage.',
      'I tend to be a loner.',
      'Without strict laws, it is hard to tell what people might do.',
      'I like to think of myself as child like, playful person.',
      'I have trouble accepting and expressing my tender, gentle side.',
      'There is nothing so urgent that cannot wait until tomorrow.',
    ],
  },
];

function padHm(totalMinutes: number) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function liveWindowToday() {
  const now = new Date();
  const ymd = istYmd(now);
  const [hour, minute] = istHm(now).split(':').map(Number);
  const nowMin = (hour ?? 0) * 60 + (minute ?? 0);
  let startMin = 9 * 60;
  let endMin = startMin + WINDOW_MINUTES;
  if (nowMin < startMin || nowMin > endMin) {
    startMin = Math.max(0, Math.min(nowMin - 30, 24 * 60 - 1 - WINDOW_MINUTES));
    endMin = startMin + WINDOW_MINUTES;
    if (endMin > 23 * 60 + 59) {
      endMin = 23 * 60 + 55;
      startMin = Math.max(0, endMin - WINDOW_MINUTES);
    }
  }
  return {
    ymd,
    startsAt: combineIstDateTime(ymd, padHm(startMin)),
    endsAt: combineIstDateTime(ymd, padHm(endMin)),
  };
}

function questionsData(assessmentId: string) {
  const rows: {
    assessmentId: string;
    text: string;
    setKey: string;
    questionNo: number;
    dimensionKey: string;
    kind: 'yes_no';
    orderIndex: number;
    active: boolean;
  }[] = [];
  for (const set of SETS) {
    if (set.statements.length !== 9) {
      throw new Error(`${set.setKey} must have 9 statements`);
    }
    set.statements.forEach((text, index) => {
      const questionNo = index + 1;
      rows.push({
        assessmentId,
        text,
        setKey: set.setKey,
        questionNo,
        dimensionKey: String(questionNo),
        kind: 'yes_no',
        orderIndex: rows.length,
        active: true,
      });
    });
  }
  if (rows.length !== 81) {
    throw new Error(`Expected 81 Enneagram statements, got ${rows.length}`);
  }
  return rows;
}

export async function seedEnneagramAssessment() {
  const existing = await prisma.assessment.findFirst({
    where: { name: ENNEAGRAM_ASSESSMENT_NAME },
    include: { _count: { select: { questions: true, attempts: true } } },
  });
  const { ymd, startsAt, endsAt } = liveWindowToday();
  const schedule = {
    scheduledDate: istDateOnly(ymd),
    startsAt,
    endsAt,
    durationSeconds: DURATION_SECONDS,
    status: 'published' as const,
    requireAttendance: false,
    resultVisible: true,
  };

  if (existing && existing._count.questions === 81) {
    const updated = await prisma.assessment.update({
      where: { id: existing.id },
      data: schedule,
    });
    console.log(
      `Enneagram already has 81 statements (${updated.id}); published for ${ymd} ${istHm(startsAt)}–${istHm(endsAt)} IST`,
    );
    return updated.id;
  }

  if (existing && existing._count.attempts > 0) {
    console.log(
      `Enneagram already exists (${existing.id}) with ${existing._count.questions} statements and ${existing._count.attempts} attempts; skipped replacing questions`,
    );
    return existing.id;
  }

  const assessment =
    existing ??
    (await prisma.assessment.create({
      data: {
        name: ENNEAGRAM_ASSESSMENT_NAME,
        type: 'enneagram',
        ...schedule,
      },
    }));

  if (existing) {
    await prisma.assessmentQuestion.deleteMany({ where: { assessmentId: assessment.id } });
    await prisma.assessment.update({ where: { id: assessment.id }, data: schedule });
  }

  await prisma.assessmentQuestion.createMany({
    data: questionsData(assessment.id),
  });

  console.log(
    `Enneagram created (${assessment.id}, 81 statements, 20 min, ${ymd} ${istHm(startsAt)}–${istHm(endsAt)} IST)`,
  );
  return assessment.id;
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('Enneagram assessment', async () => {
    await seedEnneagramAssessment();
  });
}
