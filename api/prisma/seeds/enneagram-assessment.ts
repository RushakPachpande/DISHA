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
      'Many people depend on my help and generosity',
      'I am constantly working hard',
      'Most people do not appreciate the real beauty of life',
      'I tend to keep my feelings to myself',
      'I am basically a middle-of-the-road person',
      'I seem to be less suspicious of people and their motives than other people are',
      'I am very good at standing up and fighting for what I want.',
      'Most people get worked up over things',
    ],
  },
  {
    setKey: 'SET II',
    statements: [
      'I am often concerned about the fact that things are not the way they should be.',
      'I take more pride in the way I serve others than in any thing else',
      'I like to work as a part of a team and I make a good team member',
      'I have a compulsive nostalgia for my past',
      'I hold on to what I have and collect items I might need to use some day',
      'Loyalty to a group is very important for me.',
      'There are very few things in life which I cannot enjoy',
      "I spot others' weak points quickly, and will exploit them if provoked.",
      'Most things in life are not worth getting upset about.',
    ],
  },
  {
    setKey: 'SET III',
    statements: [
      'I hate to waste time.',
      'I need to feel important in other people\'s lives, I like people to need me.',
      'I identify myself with professionalism.',
      'I try to look casual and natural.',
      'I am not good at engaging in small task.',
      'I find it very difficult to go against authority.',
      'Things always workout for the Best.',
      'I find it easy to express my dissatisfaction with things',
      'I am usually peaceful and calm',
    ],
  },
  {
    setKey: 'SET IV',
    statements: [
      'I often blame myself for not doing better',
      'Many people feel close to me',
      'Being able to get things organized and accomplished seems to come to me naturally',
      'I have always been attracted to symbolism.',
      'I like to synthesize and put together different ideas',
      'Before making a decision, I get additional information to make sure I am well prepared.',
      'I wish other people are more light hearted about things',
      'I am not afraid to confront other people.',
      'I like time to do just nothing.',
    ],
  },
  {
    setKey: 'SET IX',
    statements: [
      'I feel compelled to be honest',
      'I often feel over burdened by other\'s dependence on me.',
      'Projecting a successful image is very important to me.',
      'I like theatre very much and dream of being on the stage',
      'I tend to be a loner',
      'Without strict laws, it is hard to tell what people might do.',
      'I like to think of myself as child like, playful person.',
      'I have trouble accepting and expressing my tender, gentle side.',
      'There is nothing so urgent that cannot wait until tomorrow.',
    ],
  },
  {
    setKey: 'SET V',
    statements: [
      'I often the smallest flaw ruins every thing for me.',
      'I regularly compliment other people',
      'Success means a lot to me',
      'People do not feel as deeply as I do',
      'My mind goes blank when I am embarrassed or some one asks how I feel right now.',
      'I take long time to makeup my mind because I need to explore all options fully.',
      'I like other people to see me happy',
      'I enjoy exercise power.',
      'I am an extremely easy going person.',
    ],
  },
  {
    setKey: 'SET VI',
    statements: [
      'I have trouble relaxing and being playful',
      'I like to help people when I see they are in trouble or are in embarrassing situations.',
      'I like to set clear goals and to know where I stand on the way towards those goals.',
      'Other people often lack capacity to understand how I feel.',
      'I need a lot of private time and space.',
      'I often wonder if I am brave enough to do what must be done.',
      'I usually look on the brighter side of things and not at the negative side',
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
      'I let others to take the initiative',
      'I am often plagued by doubt.',
      'I like almost every one I meet.',
      'I am an aggressive, self assertive person.',
      'While there are some differences, I feel most people are pretty much the same.',
    ],
  },
  {
    setKey: 'SET VIII',
    statements: [
      'I seem to worry more than other people',
      'People often come to me for comfort and advice.',
      'I am envied by other people for how much work I get done.',
      'My environment is very important to me.',
      'I often sit back and observe other people rather than getting involved.',
      'I like to be very sure before acting.',
      'I like to tell stories.',
      'I know how to get things done.',
      'Generally I do not get very enthusiastic about things',
    ],
  },
  {
    setKey: 'SET X',
    statements: [
      'I some times sense a puritanical streak in myself.',
      'I do not feel that I have too many needs.',
      'Making decisions is not a problem for me.',
      'Manners and good taste are important to me.',
      'I seem to be more silent than others. People often ask me as to what I am thinking.',
      'I often tend to operate out of a sense of duty and responsibility.',
      'People say I am often the \'life\' of the party.',
      'I get bored easily and like to remain active.',
      'I need outside stimulation to get me going.',
    ],
  },
  {
    setKey: 'SET XI',
    statements: [
      'Being right is important for me.',
      'I some times feel that others do not appreciate what I have done for them.',
      'Some times you have to compromise your own standards in order to be successful.',
      'I do not like to think of myself as being ordinary.',
      'I have trouble in reaching out or asking for what I need.',
      'I like having limits in which to work.',
      'I like to consider the larger ramifications of events.',
      'Justice and injustice are key issues for me.',
      'I hate to waste my energy on anything',
    ],
  },
  {
    setKey: 'SET XII',
    statements: [
      'I often feel that time is running out and there is a lot left to do.',
      'I like to feel close to people.',
      'When I recall my past, I tend to remember what I did well and right rather than what I did poorly or wrong.',
      'I get preoccupied with thoughts about suffering, loss and death.',
      'If a problem arises, I like to first work it out by my self, then discuss with Others.',
      'I seem to sense danger and threat more than others.',
      'My theory is that if I like some thing, I want more of it.',
      'I protect people who are under my authority and jurisdiction.',
      'My attitude is, I am not bothered by most of the things in my life.',
    ],
  },
  {
    setKey: 'SET XIII',
    statements: [
      'I feel a need to be accountable for most of my time.',
      'Some times I feel victimized by others, as though I am being used by them.',
      'I hate to be told that something I am doing is not working.',
      'I am not satisfied with ordinary emotional responses to situations.',
      'I find it difficult to assert myself.',
      'I tend to take sides and be concerned about on whose side people are.',
      'I do not think that it is good to be sad for too long.',
      'I think of myself as being an \'earthly\' person.',
      'I can be dispassionate arbitrator because I believe, one side is as good as other.',
    ],
  },
  {
    setKey: 'SET XIV',
    statements: [
      'I am a scrupulous person.',
      'To love and be loved are the most important in life.',
      'Generally, I prefer to be involved with projects that have potential for success.',
      'I seem to absorb the feelings of a group easily, so that I often lose the sense of Where my own feelings end and where others\' feelings begin.',
      'I tend solve problems by thinking.',
      'I tend to be aware of contradictions.',
      'Wherever I work, I expect every thing to turn out to be wonderful.',
      'Generally I do not care much for introspection or too much self analysis.',
      'I have to be unsettled.',
    ],
  },
  {
    setKey: 'SET XIX',
    statements: [
      'I frequently feel frustrated because neither I nor others are the way we should be.',
      'I communicate with my friends more than they communicate with me.',
      'I tend to be assertive type of person.',
      'People have accused me of being very dramatic, but they do not understand the Intensity of my feelings.',
      'I have a very soft voice and people often have to ask me to speak up. This irritates me.',
      'I seem to be concerned about defending my position or myself more than others do.',
      'I tend to jump from one thing to another rather than going into any thing in depth.',
      'I have trouble just letting things be.',
      'I have trouble listening and paying attention.',
    ],
  },
  {
    setKey: 'SET XV',
    statements: [
      'I can identify with crusaders against evil.',
      'Emotional issues are important for me.',
      'I would do well in the advertising aspect of a project.',
      'I seem to be more bothered than most people about the termination of relationships.',
      'I like to put things in perspective. If I leave any thing out I feel I am being simplistic or naïve.',
      'I prefer to have things scheduled rather than open ended.',
      'I like to enjoy life.',
      'I think of my self as a non-conformist.',
      'I generally follow the line of least resistance',
    ],
  },
  {
    setKey: 'SET XVI',
    statements: [
      'If something is not fair, it bothers me.',
      'I feel I deserve to be in some ones life because of all I have done for them.',
      'I get so identified with my work or role that I forget who I am.',
      'Whenever a tragedy occurs, I feel one with the victim.',
      'I tend to be stingy with my time, money and self.',
      'I often find myself evaluating others in terms of whether they are a threat to me or not.',
      'I tend to be very enthusiastic with the future.',
      'I do not like to be concerned.',
      'I take pride in being a stable person.',
    ],
  },
  {
    setKey: 'SET XVII',
    statements: [
      'I feel compelled to keep trying to improve myself and what I am doing.',
      'I think as a nurturing kind of person.',
      'I believe that appearances are important.',
      'I have been accused of being aloof.',
      'I hate it when I do not get my moneys\' worth.',
      'Prudence is a very important virtue for me.',
      'I like to cheer people up.',
      'I do not like to be told to adjust myself.',
      'I tend to play things down to get other people settle down.',
    ],
  },
  {
    setKey: 'SET XVIII',
    statements: [
      'I feel I have to be perfect before others will love me or approve of me.',
      'When I have time off, I look for people to help.',
      'I feel I need many achievements before other people will notice me.',
      'I find myself swinging between highs and lows. I do not feel very alive when I am in the middle of these two emotions.',
      'When I am upset with others, or myself, I frequently think of myself or them as being foolish or stupid.',
      'I constantly seem to be working or challenging my \'fears\'.',
      'I avoid getting in to serious issues most of the time.',
      'I am constantly working hard to improve situations.',
      'I do not think myself as being important.',
    ],
  },
  {
    setKey: 'SET XX',
    statements: [
      'I seem to see things in terms of right or wrong, good or bad.',
      'I like taking care of others.',
      'First impressions count.',
      'The arts and artistic expressions are very important as means of channeling Emotions.',
      'I tend to be more of a taker than a giver.',
      'I often fantasize that I am in the position of a \'hero\'',
      'I remember my childhood as being a happy one.',
      'I think other people create their own problems.',
      'I agree with this statement” why stand when you can sit, and why sit when you can lie down.',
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
  const totalStatements = SETS.length * 9;
  if (rows.length !== totalStatements) {
    throw new Error(`Expected ${totalStatements} Enneagram statements, got ${rows.length}`);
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

  const totalStatements = SETS.length * 9;

  if (existing && existing._count.questions === totalStatements) {
    const updated = await prisma.assessment.update({
      where: { id: existing.id },
      data: schedule,
    });
    console.log(
      `Enneagram already has ${totalStatements} statements (${updated.id}); published for ${ymd} ${istHm(startsAt)}–${istHm(endsAt)} IST`,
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
    `Enneagram created (${assessment.id}, ${totalStatements} statements, 20 min, ${ymd} ${istHm(startsAt)}–${istHm(endsAt)} IST)`,
  );
  return assessment.id;
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('Enneagram assessment', async () => {
    await seedEnneagramAssessment();
  });
}