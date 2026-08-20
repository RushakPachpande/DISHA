import { prisma } from '../../src/lib/prisma.js';
import { combineIstDateTime, istDateOnly, istYmd } from '../../src/lib/ist-date.js';
import { PRACTICE_QUIZ_NAME, SAMPLE_QUESTIONS } from './constants.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

function dateAt(daysOffset: number, hours: number, minutes = 0) {
  const base = new Date();
  base.setUTCDate(base.getUTCDate() + daysOffset);
  const ymd = istYmd(base);
  const hm = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return combineIstDateTime(ymd, hm);
}

export async function seedPracticeQuiz() {
  const existing = await prisma.quiz.findFirst({ where: { name: PRACTICE_QUIZ_NAME } });
  if (existing) {
    console.log(`Practice Quiz already exists (${existing.id}); skipped`);
    return existing.id;
  }

  const startsAt = dateAt(0, 12);
  const endsAt = dateAt(0, 15);
  const quiz = await prisma.quiz.create({
    data: {
      name: PRACTICE_QUIZ_NAME,
      scheduledDate: istDateOnly(istYmd(startsAt)),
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

  console.log(`Practice Quiz created (${quiz.id}, ${SAMPLE_QUESTIONS.length} questions)`);
  return quiz.id;
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('practice quiz', async () => {
    await seedPracticeQuiz();
  });
}
