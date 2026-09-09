/**
 * Dev-only dummy program data for DISHA catalog courses (non-PGDM).
 * Clones ASM/PGDM quizzes, activities, reflections, attendance, assessments
 * onto each IBMR/IPS catalog course and fills 50 students with random scores.
 *
 * Usage (from api/): npm run prisma:seed:dummy
 * Prerequisite: npm run prisma:seed:catalog (+ PGDM content from import)
 */
import crypto from 'node:crypto';
import '../src/config/load-env.js';
import bcrypt from 'bcryptjs';
import { Prisma } from '../src/generated/prisma/client.js';
import { hashToken } from '../src/lib/auth-sessions.js';
import { newAttendanceToken } from '../src/lib/attendance.js';
import { resultFromAttempt } from '../src/lib/assessment-lifecycle.js';
import { prisma } from '../src/lib/prisma.js';

const STUDENTS_PER_COURSE = 50;
const STUDENT_PASSWORD = 'Test@1234';
const EMAIL_DOMAIN = 'disha.test';

const CATALOG = [
  {
    collegeName: 'IBMR',
    courses: [
      { code: 'MCA', name: 'MCA' },
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
    ],
  },
  {
    collegeName: 'IPS',
    courses: [
      { code: 'MBA_REGULAR', name: 'MBA REGULAR' },
      { code: 'MBA_PREMIUM', name: 'MBA PREMIUM' },
    ],
  },
] as const;

const FIRST_NAMES = [
  'Aarav',
  'Vivaan',
  'Aditya',
  'Vihaan',
  'Arjun',
  'Sai',
  'Reyansh',
  'Ayaan',
  'Krishna',
  'Ishaan',
  'Ananya',
  'Aadhya',
  'Diya',
  'Saanvi',
  'Kiara',
  'Myra',
  'Pari',
  'Anika',
  'Navya',
  'Riya',
] as const;

const LAST_NAMES = [
  'Sharma',
  'Patel',
  'Singh',
  'Kumar',
  'Gupta',
  'Mehta',
  'Joshi',
  'Nair',
  'Reddy',
  'Iyer',
  'Desai',
  'Khan',
  'Chopra',
  'Malhotra',
  'Banerjee',
] as const;

function assertDishaTarget() {
  const url = process.env.DATABASE_URL ?? '';
  const looksLikeDisha = url.includes(':5435') || url.includes('disha_induction');
  if (!looksLikeDisha) {
    throw new Error(
      'seed-dummy-data.ts refuses to run: DATABASE_URL is not the DISHA database.\n' +
        'Point api/.env.dev at disha_induction on port 5435 (see api/.env.dev.example).',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed-dummy-data.ts refuses to run when NODE_ENV=production.');
  }
}

function collegeSlug(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function dummyEmailPrefix(collegeName: string, courseCode: string) {
  return `dummy.${collegeSlug(collegeName)}.${courseCode.toLowerCase()}.`;
}

function dummyEmail(collegeName: string, courseCode: string, index: number) {
  const nn = String(index).padStart(2, '0');
  return `${dummyEmailPrefix(collegeName, courseCode)}${nn}@${EMAIL_DOMAIN}`;
}

function randomInt(min: number, max: number) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function randomScore(max: number) {
  if (max <= 0) return 0;
  return randomInt(0, max);
}

function pickName(index: number) {
  const firstName = FIRST_NAMES[index % FIRST_NAMES.length]!;
  const lastName = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]!;
  return { firstName, lastName, fullName: `${firstName} ${lastName}` };
}

async function loadSourcePgdm() {
  const course = await prisma.course.findFirst({
    where: { code: 'PGDM', active: true },
    include: { college: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!course) {
    throw new Error(
      'No PGDM course found. Import legacy data (or create ASM/PGDM) before seeding dummy catalog data.',
    );
  }

  const [quizCount, activityCount, reflectionCount, sessionCount] = await Promise.all([
    prisma.quiz.count({ where: { courseId: course.id } }),
    prisma.activity.count({ where: { courseId: course.id } }),
    prisma.reflection.count({ where: { courseId: course.id } }),
    prisma.attendanceSession.count({ where: { courseId: course.id } }),
  ]);

  if (quizCount + activityCount + reflectionCount + sessionCount === 0) {
    throw new Error(
      `PGDM course ${course.college.name}/${course.code} has no quizzes, activities, reflections, or attendance sessions to clone.`,
    );
  }

  console.log(
    `Source template: ${course.college.name}/${course.code} ` +
      `(quizzes=${quizCount}, activities=${activityCount}, reflections=${reflectionCount}, sessions=${sessionCount})`,
  );

  return course;
}

type IdMap = Map<string, string>;

async function cloneQuizzes(sourceCourseId: string, targetCourseId: string) {
  const quizzes = await prisma.quiz.findMany({
    where: { courseId: sourceCourseId },
    include: {
      questions: {
        orderBy: { orderIndex: 'asc' },
        include: { options: { orderBy: { orderIndex: 'asc' } } },
      },
    },
    orderBy: { scheduledDate: 'asc' },
  });

  const quizIdMap: IdMap = new Map();
  const questionIdMap: IdMap = new Map();

  for (const quiz of quizzes) {
    const created = await prisma.quiz.create({
      data: {
        courseId: targetCourseId,
        name: quiz.name,
        scheduledDate: quiz.scheduledDate,
        startsAt: quiz.startsAt,
        endsAt: quiz.endsAt,
        durationSeconds: quiz.durationSeconds,
        status: quiz.status,
        requireAttendance: quiz.requireAttendance,
        requireGeofence: quiz.requireGeofence,
        allowPrevious: quiz.allowPrevious,
        questionShuffle: quiz.questionShuffle,
        optionShuffle: quiz.optionShuffle,
        scoreVisible: quiz.scoreVisible,
        answersVisible: quiz.answersVisible,
        dailyLeaderboardVisible: quiz.dailyLeaderboardVisible,
        overallLeaderboardVisible: quiz.overallLeaderboardVisible,
        dailyGroupLeaderboardVisible: quiz.dailyGroupLeaderboardVisible,
        overallGroupLeaderboardVisible: quiz.overallGroupLeaderboardVisible,
        countsForGroupLeaderboard: quiz.countsForGroupLeaderboard,
        leaderboardReleasedAt: quiz.leaderboardReleasedAt,
        questions: {
          create: quiz.questions.map((q) => ({
            type: q.type,
            text: q.text,
            imagePath: q.imagePath,
            marks: q.marks,
            active: q.active,
            orderIndex: q.orderIndex,
            options: {
              create: q.options.map((o) => ({
                text: o.text,
                isCorrect: o.isCorrect,
                orderIndex: o.orderIndex,
              })),
            },
          })),
        },
      },
      include: { questions: true },
    });
    quizIdMap.set(quiz.id, created.id);
    for (let i = 0; i < quiz.questions.length; i += 1) {
      const srcQ = quiz.questions[i]!;
      const dstQ = created.questions.find((row) => row.orderIndex === srcQ.orderIndex);
      if (dstQ) questionIdMap.set(srcQ.id, dstQ.id);
    }
  }

  return { quizIdMap, questionIdMap, quizzes };
}

async function cloneActivities(
  sourceCourseId: string,
  targetCourseId: string,
  groupCodeToId: Map<string, string>,
) {
  const activities = await prisma.activity.findMany({
    where: { courseId: sourceCourseId },
    include: { applicableGroups: { include: { group: true } } },
    orderBy: { activityDate: 'asc' },
  });

  const activityIdMap: IdMap = new Map();

  for (const activity of activities) {
    const created = await prisma.activity.create({
      data: {
        courseId: targetCourseId,
        name: activity.name,
        description: activity.description,
        type: activity.type,
        maxMarks: activity.maxMarks,
        maxIndividualMarks: activity.maxIndividualMarks,
        maxGroupMarks: activity.maxGroupMarks,
        activityDate: activity.activityDate,
        status: activity.status === 'draft' ? 'completed' : activity.status,
        countsForLeaderboard: activity.countsForLeaderboard,
        visibleToStudents: activity.visibleToStudents,
      },
    });
    activityIdMap.set(activity.id, created.id);

    const groupLinks = activity.applicableGroups
      .map((link) => groupCodeToId.get(link.group.code))
      .filter((id): id is string => Boolean(id))
      .map((groupId) => ({ activityId: created.id, groupId }));

    if (groupLinks.length > 0) {
      await prisma.activityGroup.createMany({ data: groupLinks, skipDuplicates: true });
    }
  }

  return { activityIdMap, activities };
}

async function cloneReflections(sourceCourseId: string, targetCourseId: string) {
  const reflections = await prisma.reflection.findMany({
    where: { courseId: sourceCourseId },
    include: { questions: { orderBy: { orderIndex: 'asc' } } },
    orderBy: { scheduledDate: 'asc' },
  });

  const reflectionIdMap: IdMap = new Map();
  const questionIdMap: IdMap = new Map();

  for (const reflection of reflections) {
    const created = await prisma.reflection.create({
      data: {
        courseId: targetCourseId,
        title: reflection.title,
        scheduledDate: reflection.scheduledDate,
        startsAt: reflection.startsAt,
        endsAt: reflection.endsAt,
        status: reflection.status === 'draft' ? 'closed' : reflection.status,
        evaluationEnabled: reflection.evaluationEnabled,
        maxPoints: reflection.maxPoints,
        questions: {
          create: reflection.questions.map((q) => ({
            text: q.text,
            expectedAnswer: q.expectedAnswer,
            orderIndex: q.orderIndex,
            required: q.required,
          })),
        },
      },
      include: { questions: true },
    });
    reflectionIdMap.set(reflection.id, created.id);
    for (const srcQ of reflection.questions) {
      const dstQ = created.questions.find((row) => row.orderIndex === srcQ.orderIndex);
      if (dstQ) questionIdMap.set(srcQ.id, dstQ.id);
    }
  }

  return { reflectionIdMap, questionIdMap, reflections };
}

async function cloneAttendanceSessions(sourceCourseId: string, targetCourseId: string) {
  const sessions = await prisma.attendanceSession.findMany({
    where: { courseId: sourceCourseId },
    orderBy: { date: 'asc' },
  });

  const sessionIdMap: IdMap = new Map();

  for (const session of sessions) {
    const token = newAttendanceToken();
    const tokenHash = hashToken(token);
    const created = await prisma.attendanceSession.create({
      data: {
        courseId: targetCourseId,
        date: session.date,
        name: session.name,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        markMode: session.markMode,
        qrTokenHash: tokenHash,
        qrExpiresAt: session.qrExpiresAt,
        qrGeneration: 0,
        active: false,
        latitude: session.latitude,
        longitude: session.longitude,
        radiusMeters: session.radiusMeters,
        qrTokens: {
          create: { tokenHash },
        },
      },
    });
    sessionIdMap.set(session.id, created.id);
  }

  return { sessionIdMap, sessions };
}

async function cloneAssessments(sourceCourseId: string, targetCourseId: string) {
  const assessments = await prisma.assessment.findMany({
    where: { courseId: sourceCourseId },
    include: { questions: { orderBy: { orderIndex: 'asc' } } },
    orderBy: { scheduledDate: 'asc' },
  });

  const assessmentIdMap: IdMap = new Map();
  const cloned: Array<{
    id: string;
    type: string;
    startsAt: Date;
    endsAt: Date;
    durationSeconds: number;
    questions: { id: string; dimensionKey: string }[];
  }> = [];

  for (const assessment of assessments) {
    const created = await prisma.assessment.create({
      data: {
        courseId: targetCourseId,
        name: assessment.name,
        type: assessment.type,
        scheduledDate: assessment.scheduledDate,
        startsAt: assessment.startsAt,
        endsAt: assessment.endsAt,
        durationSeconds: assessment.durationSeconds,
        status: assessment.status === 'draft' ? 'closed' : assessment.status,
        requireAttendance: assessment.requireAttendance,
        resultVisible: assessment.resultVisible,
        allowPrevious: assessment.allowPrevious,
        questions: {
          create: assessment.questions.map((q) => ({
            text: q.text,
            setKey: q.setKey,
            questionNo: q.questionNo,
            dimensionKey: q.dimensionKey,
            kind: q.kind,
            orderIndex: q.orderIndex,
            active: q.active,
          })),
        },
      },
      include: { questions: { where: { active: true }, orderBy: { orderIndex: 'asc' } } },
    });
    assessmentIdMap.set(assessment.id, created.id);
    cloned.push({
      id: created.id,
      type: created.type,
      startsAt: created.startsAt,
      endsAt: created.endsAt,
      durationSeconds: created.durationSeconds,
      questions: created.questions.map((q) => ({ id: q.id, dimensionKey: q.dimensionKey })),
    });
  }

  return { assessmentIdMap, assessments: cloned };
}

async function cloneSpecializations(sourceCourseId: string, targetCourseId: string) {
  const rows = await prisma.specialization.findMany({
    where: { courseId: sourceCourseId },
    orderBy: { name: 'asc' },
  });
  const createdIds: string[] = [];
  for (const row of rows) {
    const existing = await prisma.specialization.findFirst({
      where: { courseId: targetCourseId, name: row.name },
    });
    if (existing) {
      createdIds.push(existing.id);
      continue;
    }
    const created = await prisma.specialization.create({
      data: { courseId: targetCourseId, name: row.name, active: row.active },
    });
    createdIds.push(created.id);
  }
  return createdIds;
}

async function ensureContentCloned(
  sourceCourseId: string,
  targetCourseId: string,
  groups: { id: string; code: string }[],
) {
  const existingQuizzes = await prisma.quiz.count({ where: { courseId: targetCourseId } });
  const groupCodeToId = new Map(groups.map((g) => [g.code, g.id]));

  if (existingQuizzes > 0) {
    console.log('  content already present — reusing');
    const [quizzes, activities, reflections, sessions, assessments] = await Promise.all([
      prisma.quiz.findMany({
        where: { courseId: targetCourseId },
        include: { questions: { where: { active: true } } },
      }),
      prisma.activity.findMany({ where: { courseId: targetCourseId } }),
      prisma.reflection.findMany({
        where: { courseId: targetCourseId },
        include: { questions: { orderBy: { orderIndex: 'asc' } } },
      }),
      prisma.attendanceSession.findMany({ where: { courseId: targetCourseId } }),
      prisma.assessment.findMany({
        where: { courseId: targetCourseId },
        include: { questions: { where: { active: true }, orderBy: { orderIndex: 'asc' } } },
      }),
    ]);
    const specializationIds = (
      await prisma.specialization.findMany({
        where: { courseId: targetCourseId },
        select: { id: true },
      })
    ).map((r) => r.id);

    return {
      quizzes,
      activities,
      reflections,
      sessions,
      assessments: assessments.map((a) => ({
        id: a.id,
        type: a.type,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        durationSeconds: a.durationSeconds,
        questions: a.questions.map((q) => ({ id: q.id, dimensionKey: q.dimensionKey })),
      })),
      specializationIds,
    };
  }

  console.log('  cloning program content from PGDM…');
  const specializationIds = await cloneSpecializations(sourceCourseId, targetCourseId);
  const { quizzes } = await cloneQuizzes(sourceCourseId, targetCourseId);
  const { activities } = await cloneActivities(sourceCourseId, targetCourseId, groupCodeToId);
  const { reflections } = await cloneReflections(sourceCourseId, targetCourseId);
  const { sessions } = await cloneAttendanceSessions(sourceCourseId, targetCourseId);
  const { assessments } = await cloneAssessments(sourceCourseId, targetCourseId);

  const targetQuizzes = await prisma.quiz.findMany({
    where: { courseId: targetCourseId },
    include: { questions: { where: { active: true } } },
  });
  const targetActivities = await prisma.activity.findMany({ where: { courseId: targetCourseId } });
  const targetReflections = await prisma.reflection.findMany({
    where: { courseId: targetCourseId },
    include: { questions: { orderBy: { orderIndex: 'asc' } } },
  });
  const targetSessions = await prisma.attendanceSession.findMany({
    where: { courseId: targetCourseId },
  });

  console.log(
    `  cloned: quizzes=${quizzes.length}, activities=${activities.length}, ` +
      `reflections=${reflections.length}, sessions=${sessions.length}, assessments=${assessments.length}`,
  );

  return {
    quizzes: targetQuizzes,
    activities: targetActivities,
    reflections: targetReflections,
    sessions: targetSessions,
    assessments,
    specializationIds,
  };
}

async function createDummyStudents(input: {
  collegeId: string;
  collegeName: string;
  courseId: string;
  courseCode: string;
  groups: { id: string }[];
  specializationIds: string[];
  passwordHash: string;
  phoneBase: number;
}) {
  const students: { id: string; groupId: string | null }[] = [];

  for (let i = 1; i <= STUDENTS_PER_COURSE; i += 1) {
    const { firstName, lastName, fullName } = pickName(i - 1);
    const email = dummyEmail(input.collegeName, input.courseCode, i);
    const group = input.groups.length > 0 ? input.groups[(i - 1) % input.groups.length]! : null;
    const specializationId =
      input.specializationIds.length > 0
        ? input.specializationIds[(i - 1) % input.specializationIds.length]!
        : null;
    const phone = String(input.phoneBase + i);

    const created = await prisma.student.create({
      data: {
        email,
        collegeEmail: email,
        passwordHash: input.passwordHash,
        phone,
        firstName,
        lastName,
        fullName,
        collegeId: input.collegeId,
        courseId: input.courseId,
        groupId: group?.id ?? null,
        specializationId,
        isActive: true,
        isGhost: false,
        mustChangePassword: false,
        groupSelectionLocked: Boolean(group),
        groupSelectedAt: group ? new Date() : null,
      },
      select: { id: true, groupId: true },
    });
    students.push({ id: created.id, groupId: created.groupId });
  }

  return students;
}

async function fillQuizAttempts(
  students: { id: string }[],
  quizzes: {
    id: string;
    questions: { id: string; marks: number }[];
    durationSeconds: number;
    startsAt: Date;
    endsAt: Date;
  }[],
) {
  let created = 0;
  for (const quiz of quizzes) {
    const maxScore = quiz.questions.reduce((sum, q) => sum + q.marks, 0);
    const questionOrder = quiz.questions.map((q) => q.id);

    for (const student of students) {
      const score = randomScore(maxScore);
      const startedAt = quiz.startsAt;
      const submittedAt = new Date(
        Math.min(quiz.endsAt.getTime(), startedAt.getTime() + quiz.durationSeconds * 1000),
      );
      await prisma.quizAttempt.create({
        data: {
          studentId: student.id,
          quizId: quiz.id,
          startedAt,
          deadlineAt: new Date(startedAt.getTime() + quiz.durationSeconds * 1000),
          submittedAt,
          status: 'submitted',
          score,
          maxScore,
          isAuthoritative: true,
          questionOrder,
          optionOrders: {} as Prisma.InputJsonValue,
        },
      });
      created += 1;
    }
  }
  return created;
}

async function fillActivityScores(
  students: { id: string; groupId: string | null }[],
  activities: {
    id: string;
    type: string;
    maxMarks: number;
    maxIndividualMarks: number | null;
    maxGroupMarks: number | null;
  }[],
  groups: { id: string }[],
) {
  let individual = 0;
  let groupScores = 0;

  for (const activity of activities) {
    const individualMax = activity.maxIndividualMarks ?? activity.maxMarks;
    const groupMax = activity.maxGroupMarks ?? activity.maxMarks;

    if (activity.type === 'individual' || activity.type === 'both') {
      for (const student of students) {
        await prisma.individualActivityScore.create({
          data: {
            activityId: activity.id,
            studentId: student.id,
            marks: randomScore(individualMax),
          },
        });
        individual += 1;
      }
    }

    if (activity.type === 'group' || activity.type === 'both') {
      for (const group of groups) {
        await prisma.groupActivityScore.create({
          data: {
            activityId: activity.id,
            groupId: group.id,
            marks: randomScore(groupMax),
          },
        });
        groupScores += 1;
      }
    }
  }

  return { individual, groupScores };
}

async function fillReflections(
  students: { id: string }[],
  reflections: {
    id: string;
    maxPoints: number;
    questions: { id: string }[];
  }[],
) {
  let created = 0;
  for (const reflection of reflections) {
    for (const student of students) {
      const points = randomScore(reflection.maxPoints);
      const submittedAt = new Date();
      await prisma.reflectionSubmission.create({
        data: {
          reflectionId: reflection.id,
          studentId: student.id,
          submittedAt,
          completedAt: submittedAt,
          points,
          answers: {
            create: reflection.questions.map((q) => ({
              questionId: q.id,
              text: 'Dummy reflection answer for testing reports.',
              matchScore: Math.random(),
              reviewStatus: 'auto_passed' as const,
              gradedAt: submittedAt,
              reviewedAt: submittedAt,
            })),
          },
        },
      });
      created += 1;
    }
  }
  return created;
}

async function fillAttendance(
  students: { id: string }[],
  sessions: { id: string; latitude: number; longitude: number }[],
) {
  let created = 0;
  for (const session of sessions) {
    for (const student of students) {
      const present = Math.random() < 0.85;
      await prisma.attendanceRecord.create({
        data: {
          studentId: student.id,
          sessionId: session.id,
          scannedAt: new Date(),
          latitude: session.latitude,
          longitude: session.longitude,
          accuracy: 10,
          distanceMeters: present ? randomInt(0, 40) : randomInt(200, 500),
          status: present ? 'present' : 'absent',
          source: 'admin',
        },
      });
      created += 1;
    }
  }
  return created;
}

async function fillAssessments(
  students: { id: string }[],
  assessments: {
    id: string;
    type: string;
    startsAt: Date;
    endsAt: Date;
    durationSeconds: number;
    questions: { id: string; dimensionKey: string }[];
  }[],
) {
  let created = 0;
  for (const assessment of assessments) {
    if (assessment.questions.length === 0) continue;
    for (const student of students) {
      const startedAt = assessment.startsAt;
      const submittedAt = new Date(
        Math.min(
          assessment.endsAt.getTime(),
          startedAt.getTime() + Math.min(assessment.durationSeconds, 600) * 1000,
        ),
      );
      const responses = assessment.questions.map((q) => ({
        questionId: q.id,
        answeredYes: Math.random() < 0.5,
        answeredAt: submittedAt,
      }));
      const result = resultFromAttempt(assessment.type, assessment.questions, responses);

      await prisma.assessmentAttempt.create({
        data: {
          studentId: student.id,
          assessmentId: assessment.id,
          startedAt,
          deadlineAt: new Date(startedAt.getTime() + assessment.durationSeconds * 1000),
          submittedAt,
          status: 'submitted',
          resultJson: result as unknown as Prisma.InputJsonValue,
          responses: {
            createMany: {
              data: responses.map((row) => ({
                questionId: row.questionId,
                answeredYes: row.answeredYes,
                answeredAt: row.answeredAt,
              })),
            },
          },
        },
      });
      created += 1;
    }
  }
  return created;
}

async function seedCourse(input: {
  college: { id: string; name: string };
  course: { id: string; code: string; name: string };
  sourceCourseId: string;
  passwordHash: string;
  phoneBase: number;
}) {
  const label = `${input.college.name}/${input.course.code}`;
  const prefix = dummyEmailPrefix(input.college.name, input.course.code);

  const existingDummy = await prisma.student.count({
    where: { email: { startsWith: prefix } },
  });
  if (existingDummy >= STUDENTS_PER_COURSE) {
    console.log(`  skip ${label}: ${existingDummy} dummy students already present`);
    return { skipped: true };
  }
  if (existingDummy > 0) {
    throw new Error(
      `${label} has ${existingDummy} partial dummy students (prefix ${prefix}). ` +
        'Delete them manually or finish a previous run before re-seeding.',
    );
  }

  const groups = await prisma.group.findMany({
    where: { courseId: input.course.id, active: true },
    orderBy: { code: 'asc' },
    select: { id: true, code: true },
  });
  if (groups.length === 0) {
    throw new Error(`${label} has no groups. Run npm run prisma:seed:catalog first.`);
  }

  const content = await ensureContentCloned(input.sourceCourseId, input.course.id, groups);

  console.log(`  creating ${STUDENTS_PER_COURSE} students…`);
  const students = await createDummyStudents({
    collegeId: input.college.id,
    collegeName: input.college.name,
    courseId: input.course.id,
    courseCode: input.course.code,
    groups,
    specializationIds: content.specializationIds,
    passwordHash: input.passwordHash,
    phoneBase: input.phoneBase,
  });

  const quizAttempts = await fillQuizAttempts(students, content.quizzes);
  const activity = await fillActivityScores(students, content.activities, groups);
  const reflections = await fillReflections(students, content.reflections);
  const attendance = await fillAttendance(students, content.sessions);
  const assessments = await fillAssessments(students, content.assessments);

  console.log(
    `  ${label}: students=${students.length}, quizAttempts=${quizAttempts}, ` +
      `activityInd=${activity.individual}, activityGrp=${activity.groupScores}, ` +
      `reflections=${reflections}, attendance=${attendance}, assessments=${assessments}`,
  );

  return { skipped: false };
}

async function main() {
  assertDishaTarget();

  console.log('=== DISHA dummy catalog data seed ===\n');

  const source = await loadSourcePgdm();
  const passwordHash = await bcrypt.hash(STUDENT_PASSWORD, 10);
  let phoneBase = 91_000_000_000 + crypto.randomInt(1, 8) * 1_000_000;

  let seeded = 0;
  let skipped = 0;

  for (const collegeDef of CATALOG) {
    const college = await prisma.college.findFirst({
      where: { name: collegeDef.collegeName, active: true },
    });
    if (!college) {
      throw new Error(
        `College ${collegeDef.collegeName} not found. Run npm run prisma:seed:catalog first.`,
      );
    }

    for (const courseDef of collegeDef.courses) {
      const course = await prisma.course.findFirst({
        where: { collegeId: college.id, code: courseDef.code, active: true },
      });
      if (!course) {
        throw new Error(
          `Course ${collegeDef.collegeName}/${courseDef.code} not found. Run npm run prisma:seed:catalog first.`,
        );
      }

      console.log(`\n${college.name}/${course.code}`);
      const result = await seedCourse({
        college,
        course,
        sourceCourseId: source.id,
        passwordHash,
        phoneBase,
      });
      phoneBase += STUDENTS_PER_COURSE + 10;
      if (result.skipped) skipped += 1;
      else seeded += 1;
    }
  }

  console.log('\n=== Summary ===');
  console.log(`Courses seeded: ${seeded}`);
  console.log(`Courses skipped (already had dummy students): ${skipped}`);
  console.log(`Student password: ${STUDENT_PASSWORD}`);
  console.log('Dummy emails: dummy.{college}.{course}.01@disha.test …');
  console.log('\nDummy catalog seed complete.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
