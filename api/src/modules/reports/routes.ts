import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { sendTabularExport, sendWorkbookExport } from '../../lib/tabular-export.js';
import { requireAdminOrChairman, requireAuth } from '../../middleware/auth.js';
import {
  dailyGroup,
  dailyGroupAll,
  dailyGroupAcrossCourses,
  dailyIndividual,
  dailyIndividualAll,
  dailyIndividualAcrossCourses,
  isAllQuizzesQuery,
  overallAcrossCourses,
  overallAsOfEndOfDay,
  overallBoardsAsOf,
  overallBoardsToday,
} from '../../lib/leaderboard.js';
import { AppError } from '../../lib/errors.js';
import {
  dashboardExportSheets,
  explicitDashboardRange,
  inclusiveDbBounds,
  inclusiveInstantBounds,
  loadDashboard,
  parseDashboardGroupId,
  parseDashboardMentorId,
  resolveDashboardRange,
} from '../../lib/dashboard-reports.js';
import { istDisplayDate, istDisplayDateTime } from '../../lib/ist-date.js';
import { loadReportsOverview } from '../../lib/reports-overview.js';
import {
  attendanceReportExportSheets,
  attendanceReportTableRows,
  filterAttendanceReportRows,
  loadAttendanceReport,
  loadAttendanceStudentHistory,
} from '../../lib/attendance-report.js';
import {
  filterStudentReportRows,
  loadStudentPerformanceHistory,
  loadStudentReport,
  parseAttendanceFilter,
  studentReportExportSheets,
  studentReportTableRows,
} from '../../lib/student-report.js';
import { attemptCorrectWrong } from '../../lib/quiz-export.js';
import { reviewStatusLabel } from '../../lib/reflection-grading.js';
import { realActiveStudentWhere, realStudentWhere } from '../../lib/real-student.js';
import { loadGroupDailyPerformance, parseHeatmapRange } from '../../lib/group-daily-performance.js';
import { loadDaywisePerformanceTrend } from '../../lib/daywise-performance-trend.js';
import { loadUnionProgramWindow } from '../../lib/settings.js';
import { filterQuery, requireProgramFilter, type ScopedRequest } from '../../lib/program-scope.js';
import {
  groupMatrixDetailExportRows,
  groupMatrixExportRows,
  loadGroupMatrix,
  loadGroupMatrixDetail,
} from '../../lib/daily-score-engine.js';

export const reportsRouter = Router();

function grantNoteText(note: string | null | undefined) {
  const trimmed = note?.trim();
  return trimmed ? trimmed : '(no note)';
}

/** Join grant notes for CSV-safe multi-value cells (use | not commas). */
function joinGrantNotes(
  grants: { note: string | null; grantedAt: Date; quiz?: { name: string } }[],
  includeQuiz: boolean,
) {
  if (grants.length === 0) return '';
  return grants
    .map((g) => {
      const when = istDisplayDateTime(g.grantedAt);
      const note = grantNoteText(g.note);
      if (includeQuiz && g.quiz) return `${g.quiz.name} (${when}): ${note}`;
      return `${when}: ${note}`;
    })
    .join(' | ');
}

type ExportRange = { from: string; to: string; groupId?: string };

function courseIdFilter(courseIds: string[]) {
  if (courseIds.length === 0) return undefined;
  return courseIds.length === 1 ? courseIds[0]! : { in: courseIds };
}

async function studentRows(range?: ExportRange, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const where = {
    ...realStudentWhere,
    ...(courseFilter ? { courseId: courseFilter } : {}),
    ...(range?.groupId ? { groupId: range.groupId } : {}),
    ...(range ? { createdAt: { lt: inclusiveInstantBounds(range.from, range.to).end } } : {}),
  };
  const db = range ? inclusiveDbBounds(range.from, range.to) : null;
  const students = await prisma.student.findMany({
    where,
    include: {
      specialization: true,
      college: true,
      group: true,
      attempts: db
        ? {
            where: {
              isAuthoritative: true,
              disqualified: false,
              quiz: { scheduledDate: { gte: db.start, lt: db.end } },
            },
          }
        : true,
      attendanceRecords: db
        ? { where: { status: 'present', session: { date: { gte: db.start, lt: db.end } } } }
        : true,
      reattemptGrants: { include: { quiz: true }, orderBy: { grantedAt: 'asc' } },
    },
    orderBy: { fullName: 'asc' },
  });
  const rankParts =
    courseIds.length === 0
      ? []
      : await Promise.all(
          courseIds.map((courseId) =>
            range
              ? overallBoardsAsOf(overallAsOfEndOfDay(range.to, courseId, range.groupId))
              : overallBoardsToday(courseId),
          ),
        );
  const ranks = rankParts.flatMap((part) => part.individuals);
  const rankById = new Map(ranks.map((r) => [r.studentId, r]));
  return students.map((s) => ({
    name: s.fullName ?? '',
    email: s.email,
    phone: s.phone,
    medicalCondition: s.medicalCondition ?? '',
    specialization: s.specialization?.name ?? '',
    college: s.college?.name ?? '',
    group: s.group?.name ?? '',
    groupSelectedAt: s.groupSelectedAt ? istDisplayDateTime(s.groupSelectedAt) : '',
    attendanceCount: s.attendanceRecords.filter((r) => r.status === 'present').length,
    quizCount: s.attempts.filter((a) => a.isAuthoritative && !a.disqualified).length,
    totalScore: rankById.get(s.id)?.score ?? 0,
    individualRank: rankById.get(s.id)?.rank ?? '',
    reattemptGrantCount: s.reattemptGrants.length,
    reattemptNotes: joinGrantNotes(s.reattemptGrants, true),
    active: s.isActive ? 'yes' : 'no',
  }));
}

async function attendanceRows(range?: ExportRange, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const db = range ? inclusiveDbBounds(range.from, range.to) : null;
  const sessions = await prisma.attendanceSession.findMany({
    where: {
      ...(courseFilter ? { courseId: courseFilter } : {}),
      ...(db ? { date: { gte: db.start, lt: db.end } } : {}),
    },
    orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
  });
  const students = await prisma.student.findMany({
    where: {
      ...realStudentWhere,
      ...(courseFilter ? { courseId: courseFilter } : {}),
      ...(range
        ? {
            ...(range.groupId ? { groupId: range.groupId } : {}),
            createdAt: { lt: inclusiveInstantBounds(range.from, range.to).end },
          }
        : {}),
    },
    include: { attendanceRecords: true, group: true },
    orderBy: { fullName: 'asc' },
  });
  return students.map((s) => {
    const row: Record<string, string> = {
      name: s.fullName ?? '',
      email: s.email,
      group: s.group?.name ?? '',
    };
    for (const session of sessions) {
      const record = s.attendanceRecords.find((r) => r.sessionId === session.id);
      const present = record?.status === 'present';
      const day = istDisplayDate(session.date);
      row[`${day} - ${session.name}`] = present ? 'Present' : 'Absent';
      row[`${day} - ${session.name} source`] =
        record?.source === 'admin' ? 'Admin' : present ? 'QR' : '';
    }
    return row;
  });
}

async function quizRows(range?: ExportRange, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const db = range ? inclusiveDbBounds(range.from, range.to) : null;
  const studentFilter = {
    ...realStudentWhere,
    ...(courseFilter ? { courseId: courseFilter } : {}),
    ...(range?.groupId ? { groupId: range.groupId } : {}),
  };
  const [attempts, grants] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        disqualified: false,
        student: studentFilter,
        ...(db
          ? {
              quiz: {
                scheduledDate: { gte: db.start, lt: db.end },
                ...(courseFilter ? { courseId: courseFilter } : {}),
              },
            }
          : courseFilter
            ? { quiz: { courseId: courseFilter } }
            : {}),
      },
      include: {
        student: { include: { group: true } },
        quiz: true,
        responses: { select: { isCorrect: true } },
      },
      orderBy: { startedAt: 'asc' },
    }),
    prisma.reattemptGrant.findMany({
      where: {
        student: studentFilter,
        ...(courseFilter ? { quiz: { courseId: courseFilter } } : {}),
      },
      orderBy: { grantedAt: 'asc' },
    }),
  ]);
  const grantsByKey = new Map<string, typeof grants>();
  for (const g of grants) {
    const key = `${g.studentId}:${g.quizId}`;
    const list = grantsByKey.get(key) ?? [];
    list.push(g);
    grantsByKey.set(key, list);
  }
  return attempts.map((a) => {
    const { correct, wrong } = attemptCorrectWrong(a.maxScore, a.responses);
    const studentGrants = grantsByKey.get(`${a.studentId}:${a.quizId}`) ?? [];
    return {
      name: a.student.fullName ?? '',
      email: a.student.email,
      group: a.student.group?.name ?? '',
      quiz: a.quiz.name,
      date: istDisplayDate(a.quiz.scheduledDate),
      status: a.status,
      correct,
      wrong,
      score: a.score,
      maxScore: a.maxScore,
      startedAt: istDisplayDateTime(a.startedAt),
      submittedAt: a.submittedAt ? istDisplayDateTime(a.submittedAt) : '',
      reattemptGrantCount: studentGrants.length,
      reattemptNotes: joinGrantNotes(studentGrants, false),
    };
  });
}

/** One row per re-attempt grant (full audit — survives wiped attempts). */
async function reattemptRows(courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const grants = await prisma.reattemptGrant.findMany({
    where: {
      student: {
        ...realStudentWhere,
        ...(courseFilter ? { courseId: courseFilter } : {}),
      },
      ...(courseFilter ? { quiz: { courseId: courseFilter } } : {}),
    },
    include: {
      student: { include: { group: true } },
      quiz: true,
    },
    orderBy: [{ grantedAt: 'asc' }],
  });
  return grants.map((g) => ({
    name: g.student.fullName ?? '',
    email: g.student.email,
    group: g.student.group?.name ?? '',
    quiz: g.quiz.name,
    quizDate: istDisplayDate(g.quiz.scheduledDate),
    note: grantNoteText(g.note),
    grantedAt: istDisplayDateTime(g.grantedAt),
    status: g.consumedAt ? 'consumed' : 'pending',
    consumedAt: g.consumedAt ? istDisplayDateTime(g.consumedAt) : '',
  }));
}

async function groupRows(range?: ExportRange, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const groups = await prisma.group.findMany({
    where: {
      ...(courseFilter ? { courseId: courseFilter } : {}),
      ...(range?.groupId ? { id: range.groupId } : {}),
    },
    include: {
      students: {
        where: range
          ? {
              ...realStudentWhere,
              createdAt: { lt: inclusiveInstantBounds(range.from, range.to).end },
            }
          : realStudentWhere,
      },
      mentor: { select: { name: true } },
    },
    orderBy: { code: 'asc' },
  });
  const rankParts =
    courseIds.length === 0
      ? []
      : await Promise.all(
          courseIds.map((courseId) =>
            range
              ? overallBoardsAsOf(overallAsOfEndOfDay(range.to, courseId, range.groupId))
              : overallBoardsToday(courseId),
          ),
        );
  const byId = new Map(
    rankParts.flatMap((part) => part.groups.map((g) => [g.groupId, g] as const)),
  );
  return groups.map((g) => {
    const board = byId.get(g.id);
    const total = board && 'total' in board ? Number(board.total) : '';
    const percentage = board && 'percentage' in board ? (board.percentage ?? '') : '';
    return {
      code: g.code,
      name: g.name,
      mentor: g.mentor?.name ?? '',
      members: g.students.length,
      capacity: g.capacity,
      overallScore: board?.score ?? 0,
      overallTotal: total,
      percentage,
      overallRank: board?.rank ?? '',
    };
  });
}

function pct(marks: number, maxMarks: number) {
  return maxMarks > 0 ? Math.round((marks / maxMarks) * 1000) / 10 : 0;
}

async function activityMarksRows(courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const activityWhere = courseFilter ? { courseId: courseFilter } : undefined;
  const [individual, group] = await Promise.all([
    prisma.individualActivityScore.findMany({
      where: {
        student: {
          ...realStudentWhere,
          ...(courseFilter ? { courseId: courseFilter } : {}),
        },
        ...(activityWhere ? { activity: activityWhere } : {}),
      },
      include: {
        activity: true,
        student: { include: { group: { select: { code: true, name: true } } } },
      },
      orderBy: [{ activity: { activityDate: 'asc' } }, { marks: 'desc' }],
    }),
    prisma.groupActivityScore.findMany({
      where: {
        ...(activityWhere ? { activity: activityWhere } : {}),
        ...(courseFilter ? { group: { courseId: courseFilter } } : {}),
      },
      include: { activity: true, group: true },
      orderBy: [{ activity: { activityDate: 'asc' } }, { marks: 'desc' }],
    }),
  ]);

  return [
    ...individual.map((s) => ({
      Activity: s.activity.name,
      Type: s.activity.type,
      Date: istDisplayDate(s.activity.activityDate),
      'Maximum Marks': s.activity.maxMarks,
      Entity: s.student.fullName?.trim() || s.student.email,
      Identifier: s.student.email,
      Group: s.student.group?.name ?? '',
      Marks: s.marks,
      Percentage: pct(s.marks, s.activity.maxMarks),
    })),
    ...group.map((s) => ({
      Activity: s.activity.name,
      Type: s.activity.type,
      Date: istDisplayDate(s.activity.activityDate),
      'Maximum Marks': s.activity.maxMarks,
      Entity: s.group.name,
      Identifier: s.group.code,
      Group: s.group.name,
      Marks: s.marks,
      Percentage: pct(s.marks, s.activity.maxMarks),
    })),
  ];
}

async function studentPerformanceRows(courseIds: string[]) {
  const { individuals } =
    courseIds.length > 1
      ? await overallAcrossCourses(courseIds)
      : {
          individuals: (await overallBoardsToday(courseIds[0]!)).individuals,
        };
  return individuals.map((r) => ({
    Student: r.fullName,
    Email: r.email,
    Group: r.groupName ?? '',
    'Quiz Points': r.quizPoints,
    'Individual Activity Points': r.activityPoints,
    Total: r.total,
    Score: r.score,
    Percentage: r.percentage ?? '',
    Rank: r.rank,
    QuizzesAttempted: 'quizzesAttempted' in r ? r.quizzesAttempted : '',
    QuizCount: 'quizCount' in r ? r.quizCount : '',
  }));
}

async function groupPerformanceRows(courseIds: string[]) {
  const { groups } =
    courseIds.length > 1
      ? await overallAcrossCourses(courseIds)
      : { groups: (await overallBoardsToday(courseIds[0]!)).groups };
  return groups.map((r) => ({
    Group: r.groupName,
    Members: r.memberCount,
    Total: r.total,
    Score: r.score,
    Percentage: r.percentage ?? '',
    Rank: r.rank,
    'Students Points': r.memberPoints,
    'Quiz Points': r.quizPoints,
    'Group Activity Points': r.activityPoints,
  }));
}

async function activityPerformanceRows(activityId?: string, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const activities = await prisma.activity.findMany({
    where: {
      ...(activityId ? { id: activityId } : {}),
      ...(courseFilter ? { courseId: courseFilter } : {}),
    },
    orderBy: { activityDate: 'asc' },
  });
  const rows: Record<string, unknown>[] = [];

  for (const activity of activities) {
    if (activity.type === 'individual') {
      const scores = await prisma.individualActivityScore.findMany({
        where: {
          activityId: activity.id,
          student: {
            ...realStudentWhere,
            ...(courseFilter ? { courseId: courseFilter } : {}),
          },
        },
        include: {
          student: { include: { group: { select: { name: true } } } },
        },
        orderBy: { marks: 'desc' },
      });
      const ranked = scores
        .map((s) => ({
          score: s.marks,
          student: s.student.fullName?.trim() || s.student.email,
          group: s.student.group?.name ?? '',
          marks: s.marks,
        }))
        .sort((a, b) => b.score - a.score);
      let last: number | null = null;
      let rank = 0;
      for (const r of ranked) {
        if (last === null || r.score !== last) {
          rank += 1;
          last = r.score;
        }
        rows.push({
          Activity: activity.name,
          Type: activity.type,
          Rank: rank,
          Student: r.student,
          Group: r.group,
          Marks: r.marks,
          Percentage: pct(r.marks, activity.maxMarks),
        });
      }
    } else {
      const scores = await prisma.groupActivityScore.findMany({
        where: {
          activityId: activity.id,
          ...(courseFilter ? { group: { courseId: courseFilter } } : {}),
        },
        include: {
          group: {
            include: { _count: { select: { students: { where: realActiveStudentWhere } } } },
          },
        },
        orderBy: { marks: 'desc' },
      });
      const ranked = scores
        .map((s) => ({
          score: s.marks,
          group: s.group.name,
          memberCount: s.group._count.students,
          marks: s.marks,
        }))
        .sort((a, b) => b.score - a.score);
      let last: number | null = null;
      let rank = 0;
      for (const r of ranked) {
        if (last === null || r.score !== last) {
          rank += 1;
          last = r.score;
        }
        rows.push({
          Activity: activity.name,
          Type: activity.type,
          Rank: rank,
          Group: r.group,
          'Member Count': r.memberCount,
          Marks: r.marks,
          Percentage: pct(r.marks, activity.maxMarks),
        });
      }
    }
  }

  return rows;
}

async function reflectionGradingRows(reflectionId?: string, courseIds: string[] = []) {
  const courseFilter = courseIdFilter(courseIds);
  const reflections = await prisma.reflection.findMany({
    where: {
      ...(reflectionId ? { id: reflectionId } : {}),
      ...(courseFilter ? { courseId: courseFilter } : {}),
    },
    include: {
      questions: { orderBy: { orderIndex: 'asc' } },
      submissions: {
        where: {
          student: {
            ...realStudentWhere,
            ...(courseFilter ? { courseId: courseFilter } : {}),
          },
        },
        include: {
          student: { select: { fullName: true, email: true, group: { select: { name: true } } } },
          answers: true,
        },
        orderBy: { submittedAt: 'asc' },
      },
    },
    orderBy: { scheduledDate: 'desc' },
  });
  const rows: Record<string, unknown>[] = [];
  for (const reflection of reflections) {
    for (const sub of reflection.submissions) {
      const answersByQuestion = Object.fromEntries(sub.answers.map((a) => [a.questionId, a]));
      for (const question of reflection.questions) {
        const answer = answersByQuestion[question.id];
        rows.push({
          Reflection: reflection.title,
          Student: sub.student.fullName ?? '',
          Email: sub.student.email,
          Group: sub.student.group?.name ?? '',
          Question: question.text,
          'Expected Answer': question.expectedAnswer,
          'Student Answer': answer?.text ?? '',
          'Match%': answer?.matchScore != null ? Math.round(answer.matchScore) : '',
          Status: answer ? reviewStatusLabel(answer.reviewStatus) : 'Not answered',
          'Review Notes': answer?.reviewNotes ?? '',
          SubmittedAt: istDisplayDateTime(sub.completedAt ?? sub.submittedAt),
        });
      }
    }
  }
  return rows;
}

function dashboardQuery(query: Record<string, unknown>, courseIdOrIds: string | string[]) {
  return resolveDashboardRange(query, courseIdOrIds).then((range) => {
    if (range.error) throw new AppError(400, range.error);
    if (!range.from || !range.to) throw new AppError(400, 'from and to are required');
    const groupId = parseDashboardGroupId(query.groupId);
    if (groupId === null) throw new AppError(400, 'groupId must be a UUID');
    return { from: range.from, to: range.to, groupId };
  });
}

function studentReportQuery(query: Record<string, unknown>, courseIdOrIds: string | string[]) {
  return dashboardQuery(query, courseIdOrIds).then((base) => {
    const mentorId = parseDashboardMentorId(query.mentorId);
    if (mentorId === null) throw new AppError(400, 'mentorId must be a UUID');
    const q = String(query.q ?? '').trim();
    return { ...base, mentorId, q };
  });
}

function attendanceReportQuery(query: Record<string, unknown>, courseIdOrIds: string | string[]) {
  return dashboardQuery(query, courseIdOrIds).then((base) => {
    const attendanceStatus = parseAttendanceFilter(query.attendanceStatus);
    if (attendanceStatus === null) throw new AppError(400, 'attendanceStatus is invalid');
    const q = String(query.q ?? '').trim();
    return { ...base, attendanceStatus, q };
  });
}

async function optionalExportRange(
  query: Record<string, unknown>,
  courseIdOrIds: string | string[],
): Promise<ExportRange | undefined> {
  const parsed = await explicitDashboardRange(query, courseIdOrIds);
  if (!parsed) return undefined;
  if (parsed.error) throw new AppError(400, parsed.error);
  const groupId = parseDashboardGroupId(query.groupId);
  if (groupId === null) throw new AppError(400, 'groupId must be a UUID');
  if (!parsed.from || !parsed.to) throw new AppError(400, 'from and to are required');
  return { from: parsed.from, to: parsed.to, groupId };
}

reportsRouter.get(
  '/program-window',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      res.json(await loadUnionProgramWindow(filter.courseIds));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/dashboard/group-performance',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const { from, to } = await parseHeatmapRange(
        req.query as Record<string, unknown>,
        filter.courseIds,
      );
      res.json(await loadGroupDailyPerformance(from, to, filter.courseIds));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/dashboard/daywise-trend',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const groupId = parseDashboardGroupId(req.query.groupId);
      if (groupId === null) throw new AppError(400, 'groupId must be a UUID');
      res.json(
        await loadDaywisePerformanceTrend(
          {
            ...(req.query as Record<string, unknown>),
            groupId: groupId ?? undefined,
          },
          filter.courseIds,
        ),
      );
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/group-matrix',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const page = Number(req.query.page ?? 1);
      res.json(await loadGroupMatrix(Number.isFinite(page) ? page : 1, filter.courseIds));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/group-matrix/:groupId',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const date = typeof req.query.date === 'string' ? req.query.date : undefined;
      res.json(await loadGroupMatrixDetail(req.params.groupId, filter.courseIds, date));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/dashboard',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const scope = req.programScope ?? filter;
      const { from, to, groupId } = await dashboardQuery(
        req.query as Record<string, unknown>,
        filter.courseIds,
      );
      res.json(await loadDashboard(from, to, scope, groupId));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/overview',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const scope = req.programScope ?? filter;
      const { from, to, groupId } = await dashboardQuery(
        req.query as Record<string, unknown>,
        filter.courseIds,
      );
      res.json(await loadReportsOverview(from, to, scope, groupId));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/student',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const scope = req.programScope ?? filter;
      const studentId = parseDashboardGroupId(req.query.studentId);
      if (studentId === null) throw new AppError(400, 'studentId must be a UUID');
      if (studentId) {
        res.json(await loadStudentPerformanceHistory(studentId));
        return;
      }
      const q = await studentReportQuery(req.query as Record<string, unknown>, filter.courseIds);
      res.json(await loadStudentReport(q, scope));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/attendance',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const scope = req.programScope ?? filter;
      const studentId = parseDashboardGroupId(req.query.studentId);
      if (studentId === null) throw new AppError(400, 'studentId must be a UUID');
      if (studentId) {
        res.json(await loadAttendanceStudentHistory(studentId));
        return;
      }
      const q = await attendanceReportQuery(req.query as Record<string, unknown>, filter.courseIds);
      res.json(await loadAttendanceReport(q, scope));
    } catch (err) {
      next(err);
    }
  },
);

reportsRouter.get(
  '/export',
  requireAuth,
  requireAdminOrChairman,
  requireProgramFilter(),
  async (req: ScopedRequest, res, next) => {
    try {
      const filter = filterQuery(req);
      const scope = req.programScope ?? filter;
      const courseIds = filter.courseIds;
      const type = String(req.query.type ?? 'students');
      const format = String(req.query.format ?? 'xlsx');

      const query = req.query as Record<string, unknown>;
      const range = await optionalExportRange(query, courseIds);

      let rows: Record<string, unknown>[] = [];
      let name = 'report';
      if (type === 'students') {
        rows = await studentRows(range, courseIds);
        name = 'students';
      } else if (type === 'attendance') {
        rows = await attendanceRows(range, courseIds);
        name = 'attendance';
      } else if (type === 'quizzes') {
        rows = await quizRows(range, courseIds);
        name = 'quizzes';
      } else if (type === 'reattempts') {
        rows = await reattemptRows(courseIds);
        name = 'reattempts';
      } else if (type === 'groups') {
        rows = await groupRows(range, courseIds);
        name = 'groups';
      } else if (type === 'daily-individual') {
        const quizId = String(req.query.quizId ?? '');
        if (isAllQuizzesQuery(quizId)) {
          rows =
            courseIds.length > 1
              ? (await dailyIndividualAcrossCourses(courseIds)).rows
              : (await dailyIndividualAll(courseIds[0]!)).rows;
        } else {
          rows = quizId ? await dailyIndividual(quizId) : [];
        }
        name = 'daily-individual';
      } else if (type === 'daily-group') {
        const quizId = String(req.query.quizId ?? '');
        if (isAllQuizzesQuery(quizId)) {
          rows =
            courseIds.length > 1
              ? (await dailyGroupAcrossCourses(courseIds)).rows
              : (await dailyGroupAll(courseIds[0]!)).rows;
        } else {
          rows = quizId ? await dailyGroup(quizId) : [];
        }
        name = 'daily-group';
      } else if (type === 'overall-individual') {
        const { individuals } =
          courseIds.length > 1
            ? await overallAcrossCourses(courseIds)
            : await overallBoardsToday(courseIds[0]!);
        rows = individuals.map(({ groupQuizPoints: _groupQuizPoints, ...row }) => row);
        name = 'overall-individual';
      } else if (type === 'overall-group') {
        rows =
          courseIds.length > 1
            ? (await overallAcrossCourses(courseIds)).groups
            : (await overallBoardsToday(courseIds[0]!)).groups;
        name = 'overall-group';
      } else if (type === 'activity-marks') {
        rows = await activityMarksRows(courseIds);
        name = 'activity-marks';
      } else if (type === 'student-performance') {
        rows = await studentPerformanceRows(courseIds);
        name = 'student-performance';
      } else if (type === 'group-performance') {
        rows = await groupPerformanceRows(courseIds);
        name = 'group-performance';
      } else if (type === 'activity-performance') {
        const activityId = String(req.query.activityId ?? '');
        rows = await activityPerformanceRows(activityId || undefined, courseIds);
        name = 'activity-performance';
      } else if (type === 'reflection-grading') {
        const reflectionId = String(req.query.reflectionId ?? '');
        rows = await reflectionGradingRows(reflectionId || undefined, courseIds);
        name = 'reflection-grading';
      } else if (type === 'dashboard') {
        const { from, to, groupId } = await dashboardQuery(query, courseIds);
        const payload = await loadDashboard(from, to, scope, groupId);
        await sendWorkbookExport(res, dashboardExportSheets(payload), 'dashboard', format);
        return;
      } else if (type === 'student-report') {
        const filters = await studentReportQuery(query, courseIds);
        const payload = await loadStudentReport(filters, scope);
        const filtered = filterStudentReportRows(payload.students, { q: filters.q });
        const sheets = studentReportExportSheets(payload, filtered);
        if (format === 'csv') {
          await sendTabularExport(res, studentReportTableRows(filtered), 'student-report', format);
          return;
        }
        await sendWorkbookExport(res, sheets, 'student-report', format);
        return;
      } else if (type === 'attendance-report') {
        const filters = await attendanceReportQuery(query, courseIds);
        const payload = await loadAttendanceReport(filters, scope);
        const filtered = filterAttendanceReportRows(payload.students, {
          attendanceStatus: filters.attendanceStatus,
          q: filters.q,
          hasSessionsOnTo: payload.hasSessionsOnTo,
        });
        if (format === 'csv') {
          await sendTabularExport(
            res,
            attendanceReportTableRows(filtered, payload.last4Days),
            'attendance-report',
            format,
          );
          return;
        }
        const sheets = attendanceReportExportSheets(payload, filtered);
        const matrix = await attendanceRows({
          from: filters.from,
          to: filters.to,
          groupId: filters.groupId,
        });
        sheets.push({ name: 'Session matrix', rows: matrix });
        await sendWorkbookExport(res, sheets, 'attendance-report', format);
        return;
      } else if (type === 'group-matrix') {
        rows = await groupMatrixExportRows(courseIds);
        name = 'group-matrix';
      } else if (type === 'group-matrix-detail') {
        const groupId = String(req.query.groupId ?? '');
        const date = String(req.query.date ?? '');
        if (!groupId || !date) throw new AppError(400, 'groupId and date are required');
        rows = await groupMatrixDetailExportRows(groupId, date, courseIds);
        name = 'group-matrix-detail';
      }

      await sendTabularExport(res, rows, name, format);
    } catch (err) {
      next(err);
    }
  },
);
