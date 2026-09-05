import { prisma } from './prisma.js';
import {
  overallAsOfEndOfDay,
  overallBoardsAsOf,
  rankGroupsByPercentage,
  rankIndividualsByPercentage,
} from './leaderboard.js';
import {
  courseIdsFrom,
  inclusiveInstantBounds,
  rangeAttendanceForStudents,
  registeredScope,
  reportEventWindow,
} from './dashboard-reports.js';
import { istYmd } from './ist-date.js';
import {
  type ProgramFilter,
  type ProgramScope,
  contentWhere,
  contentWhereFilter,
  groupWhere,
  groupWhereFilter,
  studentWhere,
  studentWhereFilter,
} from './program-scope.js';
import { realPresentAttendanceWhere, realStudentWhere } from './real-student.js';

function isProgramFilter(scope: ProgramScope | ProgramFilter): scope is ProgramFilter {
  return Array.isArray((scope as ProgramFilter).courseIds);
}

function studentScope(scope: ProgramScope | ProgramFilter, groupId?: string) {
  const base = isProgramFilter(scope)
    ? { ...realStudentWhere, ...studentWhereFilter(scope) }
    : { ...realStudentWhere, ...studentWhere(scope) };
  return groupId ? { ...base, groupId } : base;
}

function contentScope(scope: ProgramScope | ProgramFilter) {
  return isProgramFilter(scope) ? contentWhereFilter(scope) : contentWhere(scope);
}

function groupsScope(scope: ProgramScope | ProgramFilter) {
  return isProgramFilter(scope) ? groupWhereFilter(scope) : groupWhere(scope);
}

export interface OverviewStudent {
  name: string;
  email: string;
  specialization: string;
  group: string;
  attendanceCount: number;
  sessionCount: number;
  attendancePct: number;
  quizCount: number;
  totalScore: number;
  overallTotal: number;
  percentage: number | null;
  individualRank: number | string;
}

export interface OverviewGroup {
  id: string;
  code: string;
  name: string;
  members: number;
  capacity: number;
  mentorName: string | null;
  overallScore: number;
  overallTotal: number;
  percentage: number | null;
  overallRank: number | string;
}

export interface OverviewStudentTop {
  name: string;
  email: string;
  group: string;
  percentage: number | null;
  individualRank: number | string;
}

export interface OverviewQuizItem {
  id: string;
  name: string;
  date: string;
  attempts: number;
  avgScorePct: number;
}

export interface OverviewReflectionItem {
  id: string;
  title: string;
  date: string;
  completed: number;
}

export interface OverviewActivityItem {
  id: string;
  name: string;
  type: string;
  date: string;
}

export interface OverviewSections {
  student: {
    conducted: true;
    students: number;
    attendancePct: number | null;
    present: number | null;
    absent: number | null;
    hasSessions: boolean;
    rows: OverviewStudentTop[];
  };
  quiz: {
    conducted: boolean;
    count: number;
    attempts: number;
    avgScorePct: number;
    items: OverviewQuizItem[];
  };
  reflection: {
    conducted: boolean;
    count: number;
    completed: number;
    eligible: number;
    completionPct: number | null;
    items: OverviewReflectionItem[];
  };
  activity: {
    conducted: boolean;
    count: number;
    individualMarks: number;
    groupMarks: number;
    items: OverviewActivityItem[];
  };
}

function rankSortValue(rank: number | string) {
  const n = typeof rank === 'number' ? rank : Number(rank);
  return Number.isFinite(n) && n > 0 ? n : Number.POSITIVE_INFINITY;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function meanAttemptPct(attempts: { score: number; maxScore: number }[]) {
  if (attempts.length === 0) return 0;
  const sum = attempts.reduce((n, a) => n + (a.maxScore > 0 ? a.score / a.maxScore : 0), 0);
  return round1((sum / attempts.length) * 100);
}

function rankedStudents(rows: OverviewStudent[]): OverviewStudentTop[] {
  return [...rows]
    .sort((a, b) => rankSortValue(a.individualRank) - rankSortValue(b.individualRank))
    .map((s) => ({
      name: s.name,
      email: s.email,
      group: s.group,
      percentage: s.percentage,
      individualRank: s.individualRank,
    }));
}

function quizItems(
  quizzes: {
    id: string;
    name: string;
    scheduledDate: Date;
    attempts: { score: number; maxScore: number }[];
  }[],
) {
  return quizzes.map((q) => ({
    id: q.id,
    name: q.name,
    date: istYmd(q.scheduledDate),
    attempts: q.attempts.length,
    avgScorePct: meanAttemptPct(q.attempts),
  }));
}

function reflectionSection(
  reflections: {
    id: string;
    title: string;
    scheduledDate: Date;
    submissions: { studentId: string }[];
  }[],
  eligible: number,
): OverviewSections['reflection'] {
  const completedIds = new Set(reflections.flatMap((r) => r.submissions.map((s) => s.studentId)));
  return {
    conducted: reflections.length > 0,
    count: reflections.length,
    completed: completedIds.size,
    eligible,
    completionPct: eligible > 0 ? round1((completedIds.size / eligible) * 100) : null,
    items: reflections.slice(0, 4).map((r) => ({
      id: r.id,
      title: r.title,
      date: istYmd(r.scheduledDate),
      completed: r.submissions.length,
    })),
  };
}

function activitySection(
  activities: {
    id: string;
    name: string;
    type: string;
    activityDate: Date;
    individualScores: { id: string }[];
    groupScores: { id: string }[];
  }[],
): OverviewSections['activity'] {
  return {
    conducted: activities.length > 0,
    count: activities.length,
    individualMarks: activities.reduce((n, a) => n + a.individualScores.length, 0),
    groupMarks: activities.reduce((n, a) => n + a.groupScores.length, 0),
    items: activities.slice(0, 4).map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      date: istYmd(a.activityDate),
    })),
  };
}

export async function loadReportsOverview(
  from: string,
  to: string,
  scope: ProgramScope | ProgramFilter,
  groupId?: string,
) {
  const instant = inclusiveInstantBounds(from, to);
  const events = reportEventWindow(from, to);
  const registered = registeredScope(scope, groupId);
  const scopedStudent = studentScope(scope, groupId);
  const content = contentScope(scope);
  const ids = courseIdsFrom(scope);
  const courseFilter = ids.length === 1 ? ids[0]! : { in: ids };

  const boardParts = await Promise.all(
    ids.map((courseId) => overallBoardsAsOf(overallAsOfEndOfDay(to, courseId, groupId))),
  );
  const boards = {
    individuals: rankIndividualsByPercentage(boardParts.flatMap((b) => b.individuals)),
    groups: rankGroupsByPercentage(boardParts.flatMap((b) => b.groups)),
  };

  const [registeredCount, sessionRows, students, quizzes, reflections, activities, groups] =
    await Promise.all([
      prisma.student.count({ where: { ...registered, createdAt: { lt: instant.end } } }),
      prisma.attendanceSession.findMany({
        where: { ...content, date: { gte: events.eventStart, lt: events.eventEnd } },
        include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
        orderBy: { startsAt: 'asc' },
      }),
      prisma.student.findMany({
        where: { ...registered, createdAt: { lt: instant.end } },
        include: {
          specialization: true,
          group: true,
          attempts: {
            where: {
              isAuthoritative: true,
              disqualified: false,
              quiz: { scheduledDate: { gte: events.eventStart, lt: events.eventEnd } },
            },
          },
          attendanceRecords: {
            where: {
              status: 'present',
              session: { date: { gte: events.eventStart, lt: events.eventEnd } },
            },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      prisma.quiz.findMany({
        where: {
          ...content,
          status: { in: ['published', 'closed'] },
          scheduledDate: { gte: events.eventStart, lt: events.eventEnd },
        },
        include: {
          attempts: {
            where: {
              isAuthoritative: true,
              disqualified: false,
              status: { in: ['submitted', 'auto_submitted'] },
              student: scopedStudent,
            },
          },
        },
        orderBy: { scheduledDate: 'asc' },
      }),
      prisma.reflection.findMany({
        where: {
          ...content,
          status: { in: ['published', 'closed'] },
          scheduledDate: { gte: events.eventStart, lt: events.eventEnd },
        },
        include: {
          submissions: {
            where: { completedAt: { not: null }, student: scopedStudent },
            select: { studentId: true },
          },
        },
        orderBy: { scheduledDate: 'asc' },
      }),
      prisma.activity.findMany({
        where: {
          ...content,
          status: { not: 'draft' },
          activityDate: { gte: events.eventStart, lt: events.eventEnd },
        },
        include: {
          individualScores: { where: { student: scopedStudent }, select: { id: true } },
          groupScores: { where: groupId ? { groupId } : undefined, select: { id: true } },
        },
        orderBy: { activityDate: 'asc' },
      }),
      prisma.group.findMany({
        where: { ...groupsScope(scope), ...(groupId ? { id: groupId } : {}), active: true },
        include: {
          mentor: { select: { name: true } },
          _count: {
            select: {
              students: { where: { ...realStudentWhere, createdAt: { lt: instant.end } } },
            },
          },
        },
        orderBy: { code: 'asc' },
      }),
    ]);

  const attendanceNow = await rangeAttendanceForStudents(
    from,
    to,
    students.map((s) => s.id),
    courseFilter,
  );
  const rangeSessions = attendanceNow.sessions;
  const attendance = {
    sessionName:
      sessionRows.length === 0
        ? null
        : sessionRows.length === 1
          ? sessionRows[0]!.name
          : `${sessionRows.length} sessions`,
    present: attendanceNow.present ?? 0,
    absent: attendanceNow.absent ?? 0,
    registered: registeredCount,
    todaySessions: sessionRows.map((s) => ({ name: s.name, present: s._count.records })),
  };
  const attendancePct = attendanceNow.pct;
  const rankById = new Map(boards.individuals.map((r) => [r.studentId, r]));
  const groupBoard = new Map(boards.groups.map((g) => [g.groupId, g]));
  const topIndividual = boards.individuals.find((r) => r.attempted) ?? null;
  const topGroup = boards.groups.find((r) => r.attempted) ?? null;

  const overviewStudents: OverviewStudent[] = students.map((s) => {
    const board = rankById.get(s.id);
    return {
      name: s.fullName ?? '',
      email: s.email,
      specialization: s.specialization?.name ?? '',
      group: s.group?.name ?? '',
      attendanceCount: s.attendanceRecords.length,
      sessionCount: rangeSessions,
      attendancePct:
        rangeSessions > 0
          ? Math.round((s.attendanceRecords.length / rangeSessions) * 1000) / 10
          : 0,
      quizCount: s.attempts.length,
      totalScore: board?.score ?? 0,
      overallTotal: board?.total ?? 0,
      percentage: board?.percentage ?? null,
      individualRank: board?.rank ?? '',
    };
  });

  const overviewGroups: OverviewGroup[] = groups.map((g) => {
    const board = groupBoard.get(g.id);
    return {
      id: g.id,
      code: g.code,
      name: g.name,
      members: g._count.students,
      capacity: g.capacity,
      mentorName: g.mentor?.name ?? null,
      overallScore: board?.score ?? 0,
      overallTotal: board?.total ?? 0,
      percentage: board?.percentage ?? null,
      overallRank: board?.rank ?? '',
    };
  });

  const quizSeries = quizItems(quizzes);
  const quizAttempts = quizzes.reduce((n, q) => n + q.attempts.length, 0);
  const hasSessions = rangeSessions > 0;

  return {
    from,
    to,
    kpis: {
      registeredStudents: registeredCount,
      attendancePct,
      quizAttempts,
      topScore: topIndividual?.score ?? null,
      topGroupScore: topGroup?.score ?? null,
      topGroupName: topGroup?.groupName ?? null,
      topIndividualName: topIndividual?.fullName ?? null,
    },
    attendance,
    quizSeries,
    topGroups: boards.groups.slice(0, 8).map((g) => ({
      groupId: g.groupId,
      groupName: g.groupName,
      score: g.score,
      memberCount: g.memberCount,
      rank: g.rank,
    })),
    students: overviewStudents,
    groups: overviewGroups,
    sessionCount: rangeSessions,
    sections: {
      student: {
        conducted: true as const,
        students: registeredCount,
        attendancePct,
        present: hasSessions ? (attendanceNow.present ?? 0) : null,
        absent: hasSessions ? (attendanceNow.absent ?? 0) : null,
        hasSessions,
        rows: rankedStudents(overviewStudents),
      },
      quiz: {
        conducted: quizzes.length > 0,
        count: quizzes.length,
        attempts: quizAttempts,
        avgScorePct: meanAttemptPct(quizzes.flatMap((q) => q.attempts)),
        items: quizSeries.slice(0, 4),
      },
      reflection: reflectionSection(reflections, registeredCount),
      activity: activitySection(activities),
    },
  };
}
