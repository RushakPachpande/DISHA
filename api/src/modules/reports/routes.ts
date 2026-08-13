import { Router } from 'express';
import ExcelJS from 'exceljs';
import { stringify } from 'csv-stringify/sync';
import { prisma } from '../../lib/prisma.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { dailyGroup, dailyIndividual, overallGroup, overallIndividual } from '../../lib/leaderboard.js';

export const reportsRouter = Router();

async function studentRows() {
  const students = await prisma.student.findMany({
    include: { specialization: true, group: true, attempts: true, attendanceRecords: true },
    orderBy: { fullName: 'asc' },
  });
  const overall = await overallIndividual();
  const rankById = new Map(overall.map((r) => [r.studentId, r]));
  return students.map((s) => ({
    name: s.fullName ?? '',
    email: s.email,
    phone: s.phone,
    specialization: s.specialization?.name ?? '',
    group: s.group?.name ?? '',
    groupSelectedAt: s.groupSelectedAt?.toISOString() ?? '',
    attendanceCount: s.attendanceRecords.length,
    quizCount: s.attempts.filter((a) => a.isAuthoritative).length,
    totalScore: rankById.get(s.id)?.score ?? 0,
    individualRank: rankById.get(s.id)?.rank ?? '',
    active: s.isActive ? 'yes' : 'no',
  }));
}

async function attendanceRows() {
  const sessions = await prisma.attendanceSession.findMany({ orderBy: { date: 'asc' } });
  const students = await prisma.student.findMany({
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
      const present = s.attendanceRecords.some((r) => r.sessionId === session.id);
      row[session.name] = present ? 'Present' : 'Absent';
    }
    return row;
  });
}

async function quizRows() {
  const attempts = await prisma.quizAttempt.findMany({
    where: { isAuthoritative: true },
    include: { student: { include: { group: true } }, quiz: true },
    orderBy: { startedAt: 'asc' },
  });
  return attempts.map((a) => ({
    name: a.student.fullName ?? '',
    email: a.student.email,
    group: a.student.group?.name ?? '',
    quiz: a.quiz.name,
    date: a.quiz.scheduledDate.toISOString().slice(0, 10),
    score: a.score,
    maxScore: a.maxScore,
    status: a.status,
    startedAt: a.startedAt.toISOString(),
    submittedAt: a.submittedAt?.toISOString() ?? '',
  }));
}

async function groupRows() {
  const groups = await prisma.group.findMany({
    include: { students: true },
    orderBy: { code: 'asc' },
  });
  const overall = await overallGroup();
  const byId = new Map(overall.map((g) => [g.groupId, g]));
  return groups.map((g) => ({
    code: g.code,
    name: g.name,
    members: g.students.length,
    capacity: g.capacity,
    overallScore: byId.get(g.id)?.score ?? 0,
    overallRank: byId.get(g.id)?.rank ?? '',
  }));
}

reportsRouter.get('/dashboard', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const [registered, profileComplete, groups, occupancy, attendanceSession, quizzes] = await Promise.all([
      prisma.student.count(),
      prisma.student.count({ where: { fullName: { not: null }, specializationId: { not: null } } }),
      prisma.group.count({ where: { active: true } }),
      prisma.group.findMany({
        where: { active: true },
        include: { _count: { select: { students: true } } },
      }),
      prisma.attendanceSession.findFirst({
        where: { date: { gte: start, lt: end } },
        include: { _count: { select: { records: true } } },
      }),
      prisma.quiz.findMany({
        where: { scheduledDate: { gte: start, lt: end }, status: { in: ['published', 'closed'] } },
        include: {
          attempts: { where: { isAuthoritative: true } },
          _count: { select: { questions: true } },
        },
      }),
    ]);

    const todayQuiz = quizzes[0];
    const submitted = todayQuiz?.attempts.filter((a) => a.status !== 'in_progress') ?? [];
    const avgScore =
      submitted.length > 0 ? submitted.reduce((s, a) => s + a.score, 0) / submitted.length : 0;
    const overallInd = await overallIndividual();
    const overallGrp = await overallGroup();
    const topIndividual = overallInd.find((r) => r.attempted) ?? null;
    const topGroup = overallGrp.find((r) => r.attempted) ?? null;

    res.json({
      registeredStudents: registered,
      profileCompletion: profileComplete,
      groups,
      occupancy: occupancy.map((g) => ({
        id: g.id,
        name: g.name,
        members: g._count.students,
        capacity: g.capacity,
      })),
      todayAttendance: attendanceSession
        ? { present: attendanceSession._count.records, sessionName: attendanceSession.name }
        : null,
      quizParticipation: todayQuiz
        ? {
            quizName: todayQuiz.name,
            started: todayQuiz.attempts.length,
            completed: submitted.length,
            completionPct:
              registered > 0 ? Math.round((submitted.length / registered) * 100) : 0,
            averageScore: Math.round(avgScore * 10) / 10,
          }
        : null,
      topIndividual,
      topGroup,
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/overview', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const [registered, sessionCount, todaySession, students, quizzes, overallInd, overallGrp, groups] =
      await Promise.all([
        prisma.student.count(),
        prisma.attendanceSession.count(),
        prisma.attendanceSession.findFirst({
          where: { date: { gte: start, lt: end } },
          include: { _count: { select: { records: true } } },
        }),
        studentRows(),
        prisma.quiz.findMany({
          where: { status: { in: ['published', 'closed'] } },
          include: {
            attempts: {
              where: { isAuthoritative: true, status: { in: ['submitted', 'auto_submitted'] } },
            },
          },
          orderBy: { scheduledDate: 'asc' },
        }),
        overallIndividual(),
        overallGroup(),
        groupRows(),
      ]);

    const topIndividual = overallInd.find((r) => r.attempted) ?? null;
    const topGroup = overallGrp.find((r) => r.attempted) ?? null;
    const present = todaySession?._count.records ?? 0;
    const absent = Math.max(0, registered - present);
    const attendancePct = registered > 0 && todaySession ? Math.round((present / registered) * 1000) / 10 : null;
    const quizAttempts = quizzes.reduce((n, q) => n + q.attempts.length, 0);

    res.json({
      kpis: {
        registeredStudents: registered,
        attendancePct,
        quizAttempts,
        topScore: topIndividual?.score ?? null,
        topGroupScore: topGroup?.score ?? null,
        topGroupName: topGroup?.groupName ?? null,
        topIndividualName: topIndividual?.fullName ?? null,
      },
      attendance: {
        sessionName: todaySession?.name ?? null,
        present,
        absent,
        registered,
      },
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
          date: q.scheduledDate.toISOString().slice(0, 10),
          attempts: q.attempts.length,
          avgScorePct: avgPct,
        };
      }),
      topGroups: overallGrp.slice(0, 8).map((g) => ({
        groupId: g.groupId,
        groupName: g.groupName,
        score: g.score,
        memberCount: g.memberCount,
        rank: g.rank,
      })),
      students: students.map((s) => ({
        ...s,
        sessionCount,
        attendancePct: sessionCount > 0 ? Math.round((s.attendanceCount / sessionCount) * 1000) / 10 : 0,
      })),
      groups,
      sessionCount,
    });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/export', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const type = String(req.query.type ?? 'students');
    const format = String(req.query.format ?? 'xlsx');

    let rows: Record<string, unknown>[] = [];
    let name = 'report';
    if (type === 'students') {
      rows = await studentRows();
      name = 'students';
    } else if (type === 'attendance') {
      rows = await attendanceRows();
      name = 'attendance';
    } else if (type === 'quizzes') {
      rows = await quizRows();
      name = 'quizzes';
    } else if (type === 'groups') {
      rows = await groupRows();
      name = 'groups';
    } else if (type === 'daily-individual') {
      const quizId = String(req.query.quizId ?? '');
      rows = quizId ? await dailyIndividual(quizId) : [];
      name = 'daily-individual';
    } else if (type === 'daily-group') {
      const quizId = String(req.query.quizId ?? '');
      rows = quizId ? await dailyGroup(quizId) : [];
      name = 'daily-group';
    } else if (type === 'overall-individual') {
      rows = await overallIndividual();
      name = 'overall-individual';
    } else if (type === 'overall-group') {
      rows = await overallGroup();
      name = 'overall-group';
    }

    if (format === 'csv') {
      const csv = stringify(rows, { header: true });
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      return res.send(csv);
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(name);
    if (rows.length > 0) {
      const keys = Object.keys(rows[0]!);
      sheet.columns = keys.map((k) => ({ header: k, key: k, width: 22 }));
      sheet.addRows(rows);
      sheet.getRow(1).font = { bold: true };
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});
