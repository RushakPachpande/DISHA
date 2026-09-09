import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

export type CollegeDeleteImpact = {
  courses: number;
  students: number;
  groups: number;
  specializations: number;
  quizzes: number;
  activities: number;
  reflections: number;
  assessments: number;
  attendanceSessions: number;
};

async function courseIdsForCollege(collegeId: string) {
  const courses = await prisma.course.findMany({
    where: { collegeId },
    select: { id: true },
  });
  return courses.map((course) => course.id);
}

function studentScope(collegeId: string, courseIds: string[]): Prisma.StudentWhereInput {
  const scope: Prisma.StudentWhereInput[] = [{ collegeId }];
  if (courseIds.length > 0) scope.push({ courseId: { in: courseIds } });
  return { OR: scope };
}

export async function getCollegeDeleteImpact(collegeId: string): Promise<CollegeDeleteImpact> {
  const college = await prisma.college.findUnique({ where: { id: collegeId } });
  if (!college) throw new AppError(404, 'College not found');

  const courseIds = await courseIdsForCollege(collegeId);
  const studentWhere = studentScope(collegeId, courseIds);
  const courseWhere =
    courseIds.length > 0 ? { courseId: { in: courseIds } } : { courseId: { in: [] } };

  const [
    courses,
    students,
    groups,
    specializations,
    quizzes,
    activities,
    reflections,
    assessments,
    attendanceSessions,
  ] = await Promise.all([
    prisma.course.count({ where: { collegeId } }),
    prisma.student.count({ where: studentWhere }),
    prisma.group.count({ where: courseWhere }),
    prisma.specialization.count({ where: courseWhere }),
    prisma.quiz.count({ where: courseWhere }),
    prisma.activity.count({ where: courseWhere }),
    prisma.reflection.count({ where: courseWhere }),
    prisma.assessment.count({ where: courseWhere }),
    prisma.attendanceSession.count({ where: courseWhere }),
  ]);

  return {
    courses,
    students,
    groups,
    specializations,
    quizzes,
    activities,
    reflections,
    assessments,
    attendanceSessions,
  };
}

async function purgeCourseScopedData(tx: Prisma.TransactionClient, courseIds: string[]) {
  if (courseIds.length === 0) return;

  await tx.assessmentResponse.deleteMany({
    where: { attempt: { assessment: { courseId: { in: courseIds } } } },
  });
  await tx.assessmentAttempt.deleteMany({
    where: { assessment: { courseId: { in: courseIds } } },
  });
  await tx.assessmentQuestion.deleteMany({
    where: { assessment: { courseId: { in: courseIds } } },
  });
  await tx.assessment.deleteMany({ where: { courseId: { in: courseIds } } });

  await tx.reflectionAnswer.deleteMany({
    where: { submission: { reflection: { courseId: { in: courseIds } } } },
  });
  await tx.reflectionSubmission.deleteMany({
    where: { reflection: { courseId: { in: courseIds } } },
  });
  await tx.reflectionQuestion.deleteMany({
    where: { reflection: { courseId: { in: courseIds } } },
  });
  await tx.reflection.deleteMany({ where: { courseId: { in: courseIds } } });

  await tx.individualActivityScore.deleteMany({
    where: { activity: { courseId: { in: courseIds } } },
  });
  await tx.groupActivityScore.deleteMany({
    where: { activity: { courseId: { in: courseIds } } },
  });
  await tx.activityGroup.deleteMany({
    where: { activity: { courseId: { in: courseIds } } },
  });
  await tx.activity.deleteMany({ where: { courseId: { in: courseIds } } });

  await tx.studentResponse.deleteMany({
    where: { attempt: { quiz: { courseId: { in: courseIds } } } },
  });
  await tx.quizAttempt.deleteMany({
    where: { quiz: { courseId: { in: courseIds } } },
  });
  await tx.reattemptGrant.deleteMany({
    where: { quiz: { courseId: { in: courseIds } } },
  });
  await tx.questionOption.deleteMany({
    where: { question: { quiz: { courseId: { in: courseIds } } } },
  });
  await tx.question.deleteMany({
    where: { quiz: { courseId: { in: courseIds } } },
  });
  await tx.quiz.deleteMany({ where: { courseId: { in: courseIds } } });

  await tx.groupDailyPerformance.deleteMany({
    where: { group: { courseId: { in: courseIds } } },
  });

  await tx.attendanceRecord.deleteMany({
    where: { session: { courseId: { in: courseIds } } },
  });
  await tx.attendanceQrToken.deleteMany({
    where: { session: { courseId: { in: courseIds } } },
  });
  await tx.attendanceSession.deleteMany({ where: { courseId: { in: courseIds } } });

  await tx.mentorUser.updateMany({
    where: { group: { courseId: { in: courseIds } } },
    data: { groupId: null },
  });
  await tx.adminUser.updateMany({
    where: { courseId: { in: courseIds } },
    data: { courseId: null },
  });
  await tx.hodUser.updateMany({
    where: { courseId: { in: courseIds } },
    data: { courseId: null },
  });

  await tx.group.deleteMany({ where: { courseId: { in: courseIds } } });
  await tx.specialization.deleteMany({ where: { courseId: { in: courseIds } } });
  await tx.courseProgramSetting.deleteMany({ where: { courseId: { in: courseIds } } });
  await tx.course.deleteMany({ where: { id: { in: courseIds } } });
}

export async function purgeCollege(collegeId: string) {
  const college = await prisma.college.findUnique({ where: { id: collegeId } });
  if (!college) throw new AppError(404, 'College not found');

  const courseIds = await courseIdsForCollege(collegeId);
  const studentWhere = studentScope(collegeId, courseIds);
  const impact = await getCollegeDeleteImpact(collegeId);

  await prisma.$transaction(async (tx) => {
    const students = await tx.student.findMany({ where: studentWhere, select: { id: true } });
    const studentIds = students.map((student) => student.id);

    if (studentIds.length > 0) {
      await tx.studentDailyPerformance.deleteMany({ where: { studentId: { in: studentIds } } });
      await tx.authSession.deleteMany({ where: { studentId: { in: studentIds } } });
      await tx.student.deleteMany({ where: { id: { in: studentIds } } });
    }

    await purgeCourseScopedData(tx, courseIds);
    await tx.college.delete({ where: { id: collegeId } });
  });

  return impact;
}
