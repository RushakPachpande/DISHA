import { prisma } from './prisma.js';
import { overallAsOfEndOfDay, overallBoardsAsOf } from './leaderboard.js';
import {
  inclusiveInstantBounds,
  rangeAttendanceForStudents,
  registeredScope,
  reportEventWindow,
} from './dashboard-reports.js';
import { istYmd } from './ist-date.js';
import { realPresentAttendanceWhere, realStudentWhere } from './real-student.js';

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

export async function loadReportsOverview(from: string, to: string, groupId?: string) {
  const instant = inclusiveInstantBounds(from, to);
  const events = reportEventWindow(from, to);
  const registered = registeredScope(groupId);

  const [registeredCount, sessionRows, students, quizzes, boards, groups] = await Promise.all([
    prisma.student.count({ where: { ...registered, createdAt: { lt: instant.end } } }),
    prisma.attendanceSession.findMany({
      where: { date: { gte: events.eventStart, lt: events.eventEnd } },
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
            quiz: { scheduledDate: { gte: events.eventStart, lt: events.eventEnd } },
          },
        },
        attendanceRecords: {
          where: { status: 'present', session: { date: { gte: events.eventStart, lt: events.eventEnd } } },
        },
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.quiz.findMany({
      where: {
        status: { in: ['published', 'closed'] },
        scheduledDate: { gte: events.eventStart, lt: events.eventEnd },
      },
      include: {
        attempts: {
          where: {
            isAuthoritative: true,
            status: { in: ['submitted', 'auto_submitted'] },
            student: groupId ? { ...realStudentWhere, groupId } : realStudentWhere,
          },
        },
      },
      orderBy: { scheduledDate: 'asc' },
    }),
    overallBoardsAsOf(overallAsOfEndOfDay(to, groupId)),
    prisma.group.findMany({
      where: { ...(groupId ? { id: groupId } : {}), active: true },
      include: {
        mentor: { select: { name: true } },
        _count: { select: { students: { where: { ...realStudentWhere, createdAt: { lt: instant.end } } } } },
      },
      orderBy: { code: 'asc' },
    }),
  ]);

  const attendanceNow = await rangeAttendanceForStudents(
    from,
    to,
    students.map((s) => s.id),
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
  const quizAttempts = quizzes.reduce((n, q) => n + q.attempts.length, 0);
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
      attendancePct: rangeSessions > 0 ? Math.round((s.attendanceRecords.length / rangeSessions) * 1000) / 10 : 0,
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
    quizSeries: quizzes.map((q) => {
      const avgPct =
        q.attempts.length > 0
          ? Math.round(
              (q.attempts.reduce((s, a) => s + (a.maxScore > 0 ? a.score / a.maxScore : 0), 0) /
                q.attempts.length) *
                1000,
            ) / 10
          : 0;
      return {
        id: q.id,
        name: q.name,
        date: istYmd(q.scheduledDate),
        attempts: q.attempts.length,
        avgScorePct: avgPct,
      };
    }),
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
  };
}
