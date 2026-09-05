import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { AuthedRequest, requireAuth, requireMentor } from '../../middleware/auth.js';
import { requireMentorGroup } from '../../lib/portal-actor.js';
import { contentWhere, resolveMentorProgramScope } from '../../lib/program-scope.js';
import {
  activityHasGroup,
  activityHasIndividual,
  groupMax,
  individualMax,
} from '../../lib/activity-caps.js';
import {
  calendarYmd,
  istDateOnly,
  istDayBounds,
  istYmd,
  serializeIstWindow,
} from '../../lib/ist-date.js';
import {
  presentAssessmentAttempt,
  expireAssessmentIfNeeded,
  isAttemptComplete,
} from '../../lib/assessment-lifecycle.js';
import { realActiveStudentWhere, realStudentWhere } from '../../lib/real-student.js';

export const mentorRouter = Router();

function appliesToGroup(activity: { applicableGroups: { groupId: string }[] }, groupId: string) {
  if (activity.applicableGroups.length === 0) return true;
  return activity.applicableGroups.some((row) => row.groupId === groupId);
}

async function groupStudents(groupId: string) {
  return prisma.student.findMany({
    where: { ...realActiveStudentWhere, groupId },
    select: { id: true, fullName: true, email: true, phone: true },
    orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
  });
}

mentorRouter.use(requireAuth, requireMentor);

mentorRouter.get('/home', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const { start, end, ymd } = istDayBounds();
    const [memberCount, sessions] = await Promise.all([
      prisma.student.count({ where: { ...realActiveStudentWhere, groupId: actor.groupId } }),
      prisma.attendanceSession.findMany({
        where: { date: { gte: start, lt: end }, ...contentWhere(scope) },
        include: {
          records: {
            where: { student: { groupId: actor.groupId, ...realStudentWhere } },
            select: { studentId: true },
          },
        },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const presentIds = new Set(
      sessions.flatMap((session) => session.records.map((row) => row.studentId)),
    );
    res.json({
      mentor: {
        id: actor.id,
        name: actor.name,
        groupId: actor.groupId,
        groupName: actor.groupName,
        memberCount,
      },
      attendance: {
        date: ymd,
        sessionCount: sessions.length,
        present: presentIds.size,
        absent: Math.max(0, memberCount - presentIds.size),
      },
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/students', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const students = await prisma.student.findMany({
      where: { ...realActiveStudentWhere, groupId: actor.groupId },
      include: { specialization: true, college: true },
      orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
    });
    res.json({
      group: { id: actor.groupId, name: actor.groupName },
      students: students.map((student) => ({
        id: student.id,
        fullName: student.fullName,
        email: student.email,
        collegeEmail: student.collegeEmail,
        phone: student.phone,
        specialization: student.specialization,
        college: student.college,
      })),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/attendance', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const dateRaw = typeof req.query.date === 'string' ? req.query.date : istYmd();
    const ymd = calendarYmd(dateRaw);
    if (!ymd) throw new AppError(400, 'Enter a valid date');
    const day = istDateOnly(ymd);
    const nextDay = new Date(day);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const [students, sessions] = await Promise.all([
      groupStudents(actor.groupId),
      prisma.attendanceSession.findMany({
        where: { date: { gte: day, lt: nextDay }, ...contentWhere(scope) },
        include: {
          records: {
            where: { student: { groupId: actor.groupId, ...realStudentWhere } },
            select: { studentId: true, status: true, source: true },
          },
        },
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    res.json({
      date: ymd,
      sessions: sessions.map((session) => ({
        id: session.id,
        name: session.name,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        active: session.active,
      })),
      students: students.map((student) => ({
        id: student.id,
        fullName: student.fullName,
        email: student.email,
        marks: Object.fromEntries(
          sessions.map((session) => {
            const record = session.records.find((row) => row.studentId === student.id);
            return [
              session.id,
              {
                present: record?.status === 'present',
                status: record?.status ?? null,
                source: record?.source ?? null,
              },
            ];
          }),
        ),
      })),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/quizzes', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const [students, quizzes] = await Promise.all([
      groupStudents(actor.groupId),
      prisma.quiz.findMany({
        where: { status: { in: ['published', 'closed'] }, ...contentWhere(scope) },
        include: {
          attempts: {
            where: {
              student: { groupId: actor.groupId, ...realStudentWhere },
              isAuthoritative: true,
            },
            select: {
              studentId: true,
              score: true,
              maxScore: true,
              status: true,
              submittedAt: true,
              disqualified: true,
            },
          },
        },
        orderBy: [{ scheduledDate: 'desc' }, { startsAt: 'desc' }],
      }),
    ]);
    res.json({
      quizzes: quizzes.map((quiz) => {
        const byStudent = new Map(quiz.attempts.map((attempt) => [attempt.studentId, attempt]));
        return {
          id: quiz.id,
          name: quiz.name,
          status: quiz.status,
          ...serializeIstWindow(quiz),
          students: students.map((student) => {
            const attempt = byStudent.get(student.id);
            return {
              id: student.id,
              fullName: student.fullName,
              email: student.email,
              attempted: Boolean(attempt),
              status: attempt?.status ?? null,
              score: attempt?.score ?? null,
              maxScore: attempt?.maxScore ?? null,
              disqualified: attempt?.disqualified ?? false,
            };
          }),
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/reflections', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const [students, reflections] = await Promise.all([
      groupStudents(actor.groupId),
      prisma.reflection.findMany({
        where: { status: { in: ['published', 'closed'] }, ...contentWhere(scope) },
        include: {
          _count: { select: { questions: true } },
          submissions: {
            where: { student: { groupId: actor.groupId, ...realStudentWhere } },
            select: { studentId: true, completedAt: true, submittedAt: true },
          },
        },
        orderBy: [{ scheduledDate: 'desc' }, { startsAt: 'desc' }],
      }),
    ]);
    res.json({
      reflections: reflections.map((reflection) => {
        const byStudent = new Map(reflection.submissions.map((row) => [row.studentId, row]));
        return {
          id: reflection.id,
          title: reflection.title,
          status: reflection.status,
          questionCount: reflection._count.questions,
          ...serializeIstWindow(reflection),
          students: students.map((student) => {
            const submission = byStudent.get(student.id);
            return {
              id: student.id,
              fullName: student.fullName,
              email: student.email,
              started: Boolean(submission),
              completed: Boolean(submission?.completedAt),
            };
          }),
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/activities', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const [students, activities] = await Promise.all([
      groupStudents(actor.groupId),
      prisma.activity.findMany({
        where: { status: { not: 'draft' }, ...contentWhere(scope) },
        include: {
          applicableGroups: true,
          groupScores: { where: { groupId: actor.groupId } },
          individualScores: { where: { student: { groupId: actor.groupId, ...realStudentWhere } } },
        },
        orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
      }),
    ]);
    res.json({
      activities: activities
        .filter((activity) => appliesToGroup(activity, actor.groupId))
        .map((activity) => {
          const groupScore = activity.groupScores[0] ?? null;
          const byStudent = new Map(activity.individualScores.map((row) => [row.studentId, row]));
          return {
            id: activity.id,
            name: activity.name,
            type: activity.type,
            activityDate: activity.activityDate,
            status: activity.status,
            group: activityHasGroup(activity.type)
              ? {
                  marks: groupScore?.marks ?? null,
                  maxMarks: groupMax(activity),
                }
              : null,
            students: activityHasIndividual(activity.type)
              ? students.map((student) => {
                  const score = byStudent.get(student.id);
                  return {
                    id: student.id,
                    fullName: student.fullName,
                    email: student.email,
                    marks: score?.marks ?? null,
                    maxMarks: individualMax(activity),
                  };
                })
              : [],
          };
        }),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/assessments', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const [students, assessments] = await Promise.all([
      groupStudents(actor.groupId),
      prisma.assessment.findMany({
        where: { status: { in: ['published', 'closed'] }, ...contentWhere(scope) },
        include: {
          _count: { select: { questions: { where: { active: true } } } },
          questions: { where: { active: true }, select: { id: true } },
          attempts: {
            where: { student: { groupId: actor.groupId, ...realStudentWhere } },
            select: {
              id: true,
              studentId: true,
              status: true,
              submittedAt: true,
              resultJson: true,
              responses: { select: { questionId: true, answeredYes: true } },
            },
          },
        },
        orderBy: [{ scheduledDate: 'desc' }, { startsAt: 'desc' }],
      }),
    ]);
    res.json({
      assessments: assessments.map((row) => {
        const byStudent = new Map(row.attempts.map((attempt) => [attempt.studentId, attempt]));
        return {
          id: row.id,
          name: row.name,
          type: row.type,
          status: row.status,
          questionCount: row._count.questions,
          ...serializeIstWindow(row),
          students: students.map((student) => {
            const attempt = byStudent.get(student.id);
            return {
              id: student.id,
              fullName: student.fullName,
              email: student.email,
              attemptId: attempt?.id ?? null,
              attempted: Boolean(attempt),
              status: attempt?.status ?? null,
              submittedAt: attempt?.submittedAt ?? null,
              complete: attempt
                ? attempt.status !== 'in_progress' &&
                  isAttemptComplete(row.questions, attempt.responses)
                : false,
            };
          }),
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

mentorRouter.get('/assessments/:id/students/:studentId', async (req: AuthedRequest, res, next) => {
  try {
    const actor = await requireMentorGroup(req);
    const scope = await resolveMentorProgramScope(actor.groupId);
    const student = await prisma.student.findFirst({
      where: { id: req.params.studentId, groupId: actor.groupId, ...realStudentWhere },
      select: { id: true, fullName: true, email: true },
    });
    if (!student) throw new AppError(404, 'Student not found');
    const assessment = await prisma.assessment.findFirst({
      where: { id: req.params.id, ...contentWhere(scope) },
      select: { id: true },
    });
    if (!assessment) throw new AppError(404, 'Assessment not found');
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { assessmentId: req.params.id, studentId: student.id },
      include: {
        assessment: true,
        responses: true,
        student: { select: { fullName: true, email: true } },
      },
    });
    if (!attempt || attempt.status === 'in_progress') {
      throw new AppError(404, 'No completed report for this student');
    }
    await expireAssessmentIfNeeded(attempt.id);
    const fresh = await prisma.assessmentAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      include: {
        assessment: true,
        responses: true,
        student: { select: { fullName: true, email: true } },
      },
    });
    const questions = await prisma.assessmentQuestion.findMany({
      where: { assessmentId: fresh.assessmentId, active: true },
      orderBy: { orderIndex: 'asc' },
    });
    if (!isAttemptComplete(questions, fresh.responses)) {
      throw new AppError(404, 'No completed report for this student');
    }
    res.json({
      attempt: presentAssessmentAttempt(fresh, questions, { includeResult: true }),
    });
  } catch (err) {
    next(err);
  }
});
