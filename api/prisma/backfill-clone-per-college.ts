/**
 * Dual-college PGDM backfill: clone shared (null courseId) program content onto
 * a PGDM course under each college that has students, then remap student FKs.
 *
 * Used when BACKFILL_CLONE_PER_COLLEGE=1.
 */
import { Prisma } from '../src/generated/prisma/client.js';
import { hashToken } from '../src/lib/auth-sessions.js';
import { newAttendanceToken } from '../src/lib/attendance.js';
import { prisma } from '../src/lib/prisma.js';

const COURSE_NAME = 'PGDM';
const COURSE_CODE = 'PGDM';

type IdMap = Map<string, string>;

export interface CloneBackfillResult {
  collegeId: string;
  courseId: string;
  collegeIds: string[];
  courseIds: string[];
}

async function findOrCreatePgdmCourse(collegeId: string) {
  let course = await prisma.course.findFirst({
    where: { collegeId, code: COURSE_CODE },
  });
  if (!course) {
    const college = await prisma.college.findUniqueOrThrow({ where: { id: collegeId } });
    course = await prisma.course.create({
      data: {
        collegeId,
        name: COURSE_NAME,
        code: COURSE_CODE,
        active: true,
      },
    });
    console.log(`  Created course: ${COURSE_NAME} under ${college.name} (${course.id})`);
  }
  return course;
}

async function copySystemSettings(courseId: string) {
  const systemSettings = await prisma.systemSetting.findMany();
  for (const row of systemSettings) {
    await prisma.courseProgramSetting.upsert({
      where: { courseId_key: { courseId, key: row.key } },
      create: { courseId, key: row.key, value: row.value },
      update: { value: row.value },
    });
  }
}

function remapId(map: IdMap, id: string | null | undefined): string | null {
  if (!id) return null;
  return map.get(id) ?? null;
}

async function cloneGroups(templateIds: string[], targetCourseId: string): Promise<IdMap> {
  const map: IdMap = new Map();
  const rows = await prisma.group.findMany({ where: { id: { in: templateIds } } });
  for (const row of rows) {
    const existing = await prisma.group.findFirst({
      where: { courseId: targetCourseId, OR: [{ code: row.code }, { name: row.name }] },
    });
    if (existing) {
      map.set(row.id, existing.id);
      continue;
    }
    const created = await prisma.group.create({
      data: {
        courseId: targetCourseId,
        code: row.code,
        name: row.name,
        capacity: row.capacity,
        active: row.active,
      },
    });
    map.set(row.id, created.id);
  }
  return map;
}

async function cloneSpecializations(templateIds: string[], targetCourseId: string): Promise<IdMap> {
  const map: IdMap = new Map();
  const rows = await prisma.specialization.findMany({ where: { id: { in: templateIds } } });
  for (const row of rows) {
    const existing = await prisma.specialization.findFirst({
      where: { courseId: targetCourseId, name: row.name },
    });
    if (existing) {
      map.set(row.id, existing.id);
      continue;
    }
    const created = await prisma.specialization.create({
      data: { courseId: targetCourseId, name: row.name, active: row.active },
    });
    map.set(row.id, created.id);
  }
  return map;
}

async function cloneQuizzes(templateIds: string[], targetCourseId: string) {
  const quizIdMap: IdMap = new Map();
  const questionIdMap: IdMap = new Map();
  const optionIdMap: IdMap = new Map();

  const quizzes = await prisma.quiz.findMany({
    where: { id: { in: templateIds } },
    include: {
      questions: {
        orderBy: { orderIndex: 'asc' },
        include: { options: { orderBy: { orderIndex: 'asc' } } },
      },
    },
  });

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
      include: {
        questions: {
          orderBy: { orderIndex: 'asc' },
          include: { options: { orderBy: { orderIndex: 'asc' } } },
        },
      },
    });
    quizIdMap.set(quiz.id, created.id);
    for (let qi = 0; qi < quiz.questions.length; qi += 1) {
      const srcQ = quiz.questions[qi]!;
      const dstQ = created.questions[qi];
      if (!dstQ) continue;
      questionIdMap.set(srcQ.id, dstQ.id);
      for (let oi = 0; oi < srcQ.options.length; oi += 1) {
        const srcO = srcQ.options[oi]!;
        const dstO = dstQ.options[oi];
        if (dstO) optionIdMap.set(srcO.id, dstO.id);
      }
    }
  }

  return { quizIdMap, questionIdMap, optionIdMap };
}

async function cloneActivities(templateIds: string[], targetCourseId: string, groupIdMap: IdMap) {
  const activityIdMap: IdMap = new Map();
  const activities = await prisma.activity.findMany({
    where: { id: { in: templateIds } },
    include: { applicableGroups: true },
  });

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
        status: activity.status,
        countsForLeaderboard: activity.countsForLeaderboard,
        visibleToStudents: activity.visibleToStudents,
      },
    });
    activityIdMap.set(activity.id, created.id);

    const links = activity.applicableGroups
      .map((link) => groupIdMap.get(link.groupId))
      .filter((id): id is string => Boolean(id))
      .map((groupId) => ({ activityId: created.id, groupId }));
    if (links.length > 0) {
      await prisma.activityGroup.createMany({ data: links, skipDuplicates: true });
    }
  }

  return activityIdMap;
}

async function cloneReflections(templateIds: string[], targetCourseId: string) {
  const reflectionIdMap: IdMap = new Map();
  const questionIdMap: IdMap = new Map();

  const reflections = await prisma.reflection.findMany({
    where: { id: { in: templateIds } },
    include: { questions: { orderBy: { orderIndex: 'asc' } } },
  });

  for (const reflection of reflections) {
    const created = await prisma.reflection.create({
      data: {
        courseId: targetCourseId,
        title: reflection.title,
        scheduledDate: reflection.scheduledDate,
        startsAt: reflection.startsAt,
        endsAt: reflection.endsAt,
        status: reflection.status,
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
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    reflectionIdMap.set(reflection.id, created.id);
    for (let i = 0; i < reflection.questions.length; i += 1) {
      const srcQ = reflection.questions[i]!;
      const dstQ = created.questions[i];
      if (dstQ) questionIdMap.set(srcQ.id, dstQ.id);
    }
  }

  return { reflectionIdMap, questionIdMap };
}

async function cloneAttendanceSessions(templateIds: string[], targetCourseId: string) {
  const sessionIdMap: IdMap = new Map();
  const sessions = await prisma.attendanceSession.findMany({
    where: { id: { in: templateIds } },
  });

  for (const session of sessions) {
    const tokenHash = hashToken(newAttendanceToken());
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
        qrTokens: { create: { tokenHash } },
      },
    });
    sessionIdMap.set(session.id, created.id);
  }

  return sessionIdMap;
}

async function cloneAssessments(templateIds: string[], targetCourseId: string) {
  const assessmentIdMap: IdMap = new Map();
  const questionIdMap: IdMap = new Map();

  const assessments = await prisma.assessment.findMany({
    where: { id: { in: templateIds } },
    include: { questions: { orderBy: { orderIndex: 'asc' } } },
  });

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
        status: assessment.status,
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
      include: { questions: { orderBy: { orderIndex: 'asc' } } },
    });
    assessmentIdMap.set(assessment.id, created.id);
    for (let i = 0; i < assessment.questions.length; i += 1) {
      const srcQ = assessment.questions[i]!;
      const dstQ = created.questions[i];
      if (dstQ) questionIdMap.set(srcQ.id, dstQ.id);
    }
  }

  return { assessmentIdMap, questionIdMap };
}

async function cloneGroupActivityScores(activityIdMap: IdMap, groupIdMap: IdMap) {
  const templateActivityIds = [...activityIdMap.keys()];
  if (templateActivityIds.length === 0) return;

  const scores = await prisma.groupActivityScore.findMany({
    where: { activityId: { in: templateActivityIds } },
  });

  for (const score of scores) {
    const newActivityId = activityIdMap.get(score.activityId);
    const newGroupId = groupIdMap.get(score.groupId);
    if (!newActivityId || !newGroupId) continue;
    await prisma.groupActivityScore.upsert({
      where: {
        activityId_groupId: { activityId: newActivityId, groupId: newGroupId },
      },
      create: {
        activityId: newActivityId,
        groupId: newGroupId,
        marks: score.marks,
        remarks: score.remarks,
      },
      update: { marks: score.marks, remarks: score.remarks },
    });
  }
}

function remapOptionOrders(
  optionOrders: Prisma.JsonValue,
  questionIdMap: IdMap,
  optionIdMap: IdMap,
): Prisma.InputJsonValue {
  if (!optionOrders || typeof optionOrders !== 'object' || Array.isArray(optionOrders)) {
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const [qId, opts] of Object.entries(optionOrders as Record<string, unknown>)) {
    const newQ = questionIdMap.get(qId) ?? qId;
    if (!Array.isArray(opts)) continue;
    out[newQ] = opts.map((o) => {
      const id = String(o);
      return optionIdMap.get(id) ?? id;
    });
  }
  return out;
}

async function remapStudentParticipation(
  studentIds: string[],
  maps: {
    groupIdMap: IdMap;
    specializationIdMap: IdMap;
    quizIdMap: IdMap;
    questionIdMap: IdMap;
    optionIdMap: IdMap;
    activityIdMap: IdMap;
    reflectionIdMap: IdMap;
    reflectionQuestionIdMap: IdMap;
    sessionIdMap: IdMap;
    assessmentIdMap: IdMap;
    assessmentQuestionIdMap: IdMap;
  },
) {
  if (studentIds.length === 0) return;

  const students = await prisma.student.findMany({
    where: { id: { in: studentIds } },
    select: { id: true, groupId: true, specializationId: true },
  });

  for (const student of students) {
    const groupId = remapId(maps.groupIdMap, student.groupId) ?? student.groupId;
    const specializationId =
      remapId(maps.specializationIdMap, student.specializationId) ?? student.specializationId;
    if (groupId !== student.groupId || specializationId !== student.specializationId) {
      await prisma.student.update({
        where: { id: student.id },
        data: { groupId, specializationId },
      });
    }
  }

  const attempts = await prisma.quizAttempt.findMany({
    where: { studentId: { in: studentIds } },
    include: { responses: true },
  });
  for (const attempt of attempts) {
    const newQuizId = maps.quizIdMap.get(attempt.quizId);
    if (!newQuizId) continue;
    const questionOrder = attempt.questionOrder.map((id) => maps.questionIdMap.get(id) ?? id);
    const optionOrders = remapOptionOrders(
      attempt.optionOrders,
      maps.questionIdMap,
      maps.optionIdMap,
    );
    await prisma.quizAttempt.update({
      where: { id: attempt.id },
      data: { quizId: newQuizId, questionOrder, optionOrders },
    });
    for (const response of attempt.responses) {
      const newQuestionId = maps.questionIdMap.get(response.questionId);
      if (!newQuestionId || newQuestionId === response.questionId) continue;
      const selected = response.selectedOptionIds;
      let selectedOptionIds: Prisma.InputJsonValue = selected as Prisma.InputJsonValue;
      if (Array.isArray(selected)) {
        selectedOptionIds = selected.map((o) => {
          const id = String(o);
          return maps.optionIdMap.get(id) ?? id;
        });
      }
      await prisma.studentResponse.update({
        where: { id: response.id },
        data: { questionId: newQuestionId, selectedOptionIds },
      });
    }
  }

  const grants = await prisma.reattemptGrant.findMany({
    where: { studentId: { in: studentIds } },
  });
  for (const grant of grants) {
    const newQuizId = maps.quizIdMap.get(grant.quizId);
    if (newQuizId) {
      await prisma.reattemptGrant.update({
        where: { id: grant.id },
        data: { quizId: newQuizId },
      });
    }
  }

  const attendance = await prisma.attendanceRecord.findMany({
    where: { studentId: { in: studentIds } },
  });
  for (const row of attendance) {
    const newSessionId = maps.sessionIdMap.get(row.sessionId);
    if (newSessionId) {
      await prisma.attendanceRecord.update({
        where: { id: row.id },
        data: { sessionId: newSessionId },
      });
    }
  }

  const indScores = await prisma.individualActivityScore.findMany({
    where: { studentId: { in: studentIds } },
  });
  for (const row of indScores) {
    const newActivityId = maps.activityIdMap.get(row.activityId);
    if (newActivityId) {
      await prisma.individualActivityScore.update({
        where: { id: row.id },
        data: { activityId: newActivityId },
      });
    }
  }

  const submissions = await prisma.reflectionSubmission.findMany({
    where: { studentId: { in: studentIds } },
    include: { answers: true },
  });
  for (const sub of submissions) {
    const newReflectionId = maps.reflectionIdMap.get(sub.reflectionId);
    if (!newReflectionId) continue;
    await prisma.reflectionSubmission.update({
      where: { id: sub.id },
      data: { reflectionId: newReflectionId },
    });
    for (const answer of sub.answers) {
      const newQ = maps.reflectionQuestionIdMap.get(answer.questionId);
      if (newQ && newQ !== answer.questionId) {
        await prisma.reflectionAnswer.update({
          where: { id: answer.id },
          data: { questionId: newQ },
        });
      }
    }
  }

  const assessmentAttempts = await prisma.assessmentAttempt.findMany({
    where: { studentId: { in: studentIds } },
    include: { responses: true },
  });
  for (const attempt of assessmentAttempts) {
    const newAssessmentId = maps.assessmentIdMap.get(attempt.assessmentId);
    if (!newAssessmentId) continue;
    await prisma.assessmentAttempt.update({
      where: { id: attempt.id },
      data: { assessmentId: newAssessmentId },
    });
    for (const response of attempt.responses) {
      const newQ = maps.assessmentQuestionIdMap.get(response.questionId);
      if (newQ && newQ !== response.questionId) {
        await prisma.assessmentResponse.update({
          where: { id: response.id },
          data: { questionId: newQ },
        });
      }
    }
  }

  // Daily performances reference groupId — remap or delete stale rows (recomputed on report load).
  await prisma.studentDailyPerformance.deleteMany({ where: { studentId: { in: studentIds } } });
}

async function remapMentorGroups(groupIdMap: IdMap) {
  const mentors = await prisma.mentorUser.findMany({
    where: { groupId: { in: [...groupIdMap.keys()] } },
    select: { id: true, groupId: true },
  });
  for (const mentor of mentors) {
    if (!mentor.groupId) continue;
    const newGroupId = groupIdMap.get(mentor.groupId);
    if (!newGroupId) continue;
    // groupId is unique — only remap if target not already taken
    const taken = await prisma.mentorUser.findFirst({
      where: { groupId: newGroupId, NOT: { id: mentor.id } },
    });
    if (taken) {
      await prisma.mentorUser.update({
        where: { id: mentor.id },
        data: { groupId: null },
      });
    } else {
      await prisma.mentorUser.update({
        where: { id: mentor.id },
        data: { groupId: newGroupId },
      });
    }
  }
}

async function deleteTemplateEntities(template: {
  groupIds: string[];
  specializationIds: string[];
  quizIds: string[];
  activityIds: string[];
  reflectionIds: string[];
  sessionIds: string[];
  assessmentIds: string[];
}) {
  // Child rows cascade from parents where configured.
  if (template.quizIds.length > 0) {
    await prisma.quiz.deleteMany({ where: { id: { in: template.quizIds } } });
  }
  if (template.activityIds.length > 0) {
    await prisma.activity.deleteMany({ where: { id: { in: template.activityIds } } });
  }
  if (template.reflectionIds.length > 0) {
    await prisma.reflection.deleteMany({ where: { id: { in: template.reflectionIds } } });
  }
  if (template.sessionIds.length > 0) {
    await prisma.attendanceSession.deleteMany({ where: { id: { in: template.sessionIds } } });
  }
  if (template.assessmentIds.length > 0) {
    await prisma.assessment.deleteMany({ where: { id: { in: template.assessmentIds } } });
  }
  if (template.specializationIds.length > 0) {
    await prisma.specialization.deleteMany({ where: { id: { in: template.specializationIds } } });
  }
  if (template.groupIds.length > 0) {
    await prisma.groupDailyPerformance.deleteMany({
      where: { groupId: { in: template.groupIds } },
    });
    await prisma.mentorUser.updateMany({
      where: { groupId: { in: template.groupIds } },
      data: { groupId: null },
    });
    await prisma.group.deleteMany({ where: { id: { in: template.groupIds } } });
  }
}

export async function runClonePerCollegeBackfill(): Promise<CloneBackfillResult> {
  console.log('=== Multi-course backfill (clone PGDM per college) ===\n');

  const collegesWithStudents = await prisma.student.groupBy({
    by: ['collegeId'],
    _count: { id: true },
    where: { collegeId: { not: null } },
  });

  const collegeIds = collegesWithStudents
    .map((row) => row.collegeId)
    .filter((id): id is string => Boolean(id));

  if (collegeIds.length === 0) {
    throw new Error('No students with collegeId found — cannot run clone-per-college backfill.');
  }

  const colleges = await prisma.college.findMany({
    where: { id: { in: collegeIds } },
    orderBy: { name: 'asc' },
  });

  console.log(`Colleges with students: ${colleges.map((c) => `${c.name} (${c.id})`).join(', ')}`);

  const [
    templateGroups,
    templateSpecs,
    templateQuizzes,
    templateActivities,
    templateReflections,
    templateSessions,
    templateAssessments,
  ] = await Promise.all([
    prisma.group.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.specialization.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.quiz.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.activity.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.reflection.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.attendanceSession.findMany({ where: { courseId: null }, select: { id: true } }),
    prisma.assessment.findMany({ where: { courseId: null }, select: { id: true } }),
  ]);

  const template = {
    groupIds: templateGroups.map((r) => r.id),
    specializationIds: templateSpecs.map((r) => r.id),
    quizIds: templateQuizzes.map((r) => r.id),
    activityIds: templateActivities.map((r) => r.id),
    reflectionIds: templateReflections.map((r) => r.id),
    sessionIds: templateSessions.map((r) => r.id),
    assessmentIds: templateAssessments.map((r) => r.id),
  };

  const templateCount =
    template.groupIds.length +
    template.quizIds.length +
    template.activityIds.length +
    template.reflectionIds.length +
    template.sessionIds.length +
    template.assessmentIds.length;

  if (templateCount === 0) {
    throw new Error(
      'No shared (courseId=null) program entities found to clone. Was the legacy dump loaded?',
    );
  }

  console.log(
    `Template entities: groups=${template.groupIds.length}, specs=${template.specializationIds.length}, ` +
      `quizzes=${template.quizIds.length}, activities=${template.activityIds.length}, ` +
      `reflections=${template.reflectionIds.length}, sessions=${template.sessionIds.length}, ` +
      `assessments=${template.assessmentIds.length}`,
  );

  const courseIds: string[] = [];
  let primaryCollegeId = colleges[0]!.id;
  let primaryCourseId = '';
  let maxStudents = -1;

  let primaryMaps: {
    groupIdMap: IdMap;
    specializationIdMap: IdMap;
    quizIdMap: IdMap;
    questionIdMap: IdMap;
    optionIdMap: IdMap;
    activityIdMap: IdMap;
    reflectionIdMap: IdMap;
    reflectionQuestionIdMap: IdMap;
    sessionIdMap: IdMap;
    assessmentIdMap: IdMap;
    assessmentQuestionIdMap: IdMap;
  } | null = null;

  // Mentors remapped once using the first college's group map (unique groupId constraint).
  let firstGroupIdMap: IdMap | null = null;

  for (const college of colleges) {
    const studentCount =
      collegesWithStudents.find((r) => r.collegeId === college.id)?._count.id ?? 0;
    console.log(`\n--- ${college.name} (${studentCount} students) ---`);

    const course = await findOrCreatePgdmCourse(college.id);
    courseIds.push(course.id);

    const groupIdMap = await cloneGroups(template.groupIds, course.id);
    const specializationIdMap = await cloneSpecializations(template.specializationIds, course.id);
    const { quizIdMap, questionIdMap, optionIdMap } = await cloneQuizzes(
      template.quizIds,
      course.id,
    );
    const activityIdMap = await cloneActivities(template.activityIds, course.id, groupIdMap);
    await cloneGroupActivityScores(activityIdMap, groupIdMap);
    const { reflectionIdMap, questionIdMap: reflectionQuestionIdMap } = await cloneReflections(
      template.reflectionIds,
      course.id,
    );
    const sessionIdMap = await cloneAttendanceSessions(template.sessionIds, course.id);
    const { assessmentIdMap, questionIdMap: assessmentQuestionIdMap } = await cloneAssessments(
      template.assessmentIds,
      course.id,
    );
    await copySystemSettings(course.id);

    const maps = {
      groupIdMap,
      specializationIdMap,
      quizIdMap,
      questionIdMap,
      optionIdMap,
      activityIdMap,
      reflectionIdMap,
      reflectionQuestionIdMap,
      sessionIdMap,
      assessmentIdMap,
      assessmentQuestionIdMap,
    };

    if (studentCount > maxStudents) {
      maxStudents = studentCount;
      primaryCollegeId = college.id;
      primaryCourseId = course.id;
      primaryMaps = maps;
    }

    const students = await prisma.student.findMany({
      where: { collegeId: college.id },
      select: { id: true },
    });
    const studentIds = students.map((s) => s.id);

    await prisma.student.updateMany({
      where: { collegeId: college.id },
      data: { courseId: course.id },
    });
    console.log(`  Assigned ${studentIds.length} students → ${COURSE_CODE}`);

    await remapStudentParticipation(studentIds, maps);
    console.log(
      `  Cloned+remapped: quizzes=${quizIdMap.size}, activities=${activityIdMap.size}, ` +
        `reflections=${reflectionIdMap.size}, sessions=${sessionIdMap.size}, assessments=${assessmentIdMap.size}`,
    );

    if (!firstGroupIdMap) firstGroupIdMap = groupIdMap;
  }

  if (firstGroupIdMap) {
    await remapMentorGroups(firstGroupIdMap);
  }

  // Orphan students (no college) → primary college PGDM + remap FKs before template delete
  if (primaryCourseId && primaryMaps) {
    const orphanRows = await prisma.student.findMany({
      where: { collegeId: null },
      select: { id: true },
    });
    if (orphanRows.length > 0) {
      await prisma.student.updateMany({
        where: { collegeId: null },
        data: { collegeId: primaryCollegeId, courseId: primaryCourseId },
      });
      await remapStudentParticipation(
        orphanRows.map((r) => r.id),
        primaryMaps,
      );
      console.log(`\nAssigned ${orphanRows.length} orphan students → primary college PGDM`);
    }
  }

  console.log('\nDeleting shared template entities…');
  await deleteTemplateEntities(template);

  return {
    collegeId: primaryCollegeId,
    courseId: primaryCourseId || courseIds[0]!,
    collegeIds,
    courseIds,
  };
}

export async function verifyClonePerCollegeBackfill(result: CloneBackfillResult) {
  console.log('\n=== Verification report (clone-per-college) ===');

  const nullCourseRemaining = await Promise.all([
    prisma.group.count({ where: { courseId: null } }),
    prisma.quiz.count({ where: { courseId: null } }),
    prisma.activity.count({ where: { courseId: null } }),
    prisma.reflection.count({ where: { courseId: null } }),
    prisma.attendanceSession.count({ where: { courseId: null } }),
    prisma.assessment.count({ where: { courseId: null } }),
  ]);
  const nullTotal = nullCourseRemaining.reduce((a, b) => a + b, 0);
  console.log(`Remaining null-courseId program entities: ${nullTotal}`);

  const mismatchRows = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM students s
    JOIN courses c ON c.id = s.course_id
    WHERE s.course_id IS NOT NULL
      AND s.college_id IS NOT NULL
      AND c.college_id <> s.college_id
  `;
  const mismatch = Number(mismatchRows[0]?.count ?? 0);
  console.log(`Students with college/course college mismatch: ${mismatch}`);

  let failed = nullTotal > 0 || mismatch > 0;

  for (const courseId of result.courseIds) {
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      include: { college: true },
    });
    if (!course) continue;
    const [students, quizzes, sessions, activities, reflections] = await Promise.all([
      prisma.student.count({ where: { courseId } }),
      prisma.quiz.count({ where: { courseId } }),
      prisma.attendanceSession.count({ where: { courseId } }),
      prisma.activity.count({ where: { courseId } }),
      prisma.reflection.count({ where: { courseId } }),
    ]);
    console.log(
      `  ${course.college.name}/${course.code}: students=${students}, quizzes=${quizzes}, ` +
        `sessions=${sessions}, activities=${activities}, reflections=${reflections}`,
    );
    if (students > 0 && quizzes === 0 && sessions === 0) {
      console.error(`  INCOMPLETE: ${course.college.name} has students but no quizzes/sessions`);
      failed = true;
    }
  }

  if (failed) {
    console.error('\nBackfill verification FAILED.');
    process.exitCode = 1;
  } else {
    console.log('\nBackfill verification PASSED.');
  }
}
