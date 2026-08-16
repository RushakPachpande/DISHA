import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { dailyGroup, dailyIndividual, overallGroup, overallIndividual } from '../../lib/leaderboard.js';
import { istDayBounds } from '../../lib/ist-date.js';
import { pickLiveOrLatestSession } from '../../lib/attendance.js';
import { attemptCorrectWrong } from '../../lib/quiz-export.js';
import { istDisplayDate, istDisplayDateTime } from '../../lib/ist-date.js';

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

async function studentRows() {
  const students = await prisma.student.findMany({
    include: {
      specialization: true,
      group: true,
      attempts: true,
      attendanceRecords: true,
      reattemptGrants: { include: { quiz: true }, orderBy: { grantedAt: 'asc' } },
    },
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
    groupSelectedAt: s.groupSelectedAt ? istDisplayDateTime(s.groupSelectedAt) : '',
    attendanceCount: s.attendanceRecords.length,
    quizCount: s.attempts.filter((a) => a.isAuthoritative).length,
    totalScore: rankById.get(s.id)?.score ?? 0,
    individualRank: rankById.get(s.id)?.rank ?? '',
    reattemptGrantCount: s.reattemptGrants.length,
    reattemptNotes: joinGrantNotes(s.reattemptGrants, true),
    active: s.isActive ? 'yes' : 'no',
  }));
}

async function attendanceRows() {
  const sessions = await prisma.attendanceSession.findMany({
    orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
  });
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
      const day = istDisplayDate(session.date);
      row[`${day} - ${session.name}`] = present ? 'Present' : 'Absent';
    }
    return row;
  });
}

async function quizRows() {
  const [attempts, grants] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: { isAuthoritative: true },
      include: {
        student: { include: { group: true } },
        quiz: true,
        responses: { select: { isCorrect: true } },
      },
      orderBy: { startedAt: 'asc' },
    }),
    prisma.reattemptGrant.findMany({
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
async function reattemptRows() {
  const grants = await prisma.reattemptGrant.findMany({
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

function serializeTodayAttendance<
  T extends { name: string; active: boolean; startsAt: Date; endsAt: Date; _count: { records: number } },
>(sessions: T[], registered: number) {
  const picked = pickLiveOrLatestSession(sessions);
  const present = picked?._count.records ?? 0;
  const todaySessions = sessions.map((s) => ({ name: s.name, present: s._count.records }));
  const sessionName = picked?.name ?? null;
  return {
    sessionName,
    present,
    absent: Math.max(0, registered - present),
    registered,
    todaySessions,
  };
}

reportsRouter.get('/dashboard', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const { start, end } = istDayBounds();

    const [registered, profileComplete, groups, occupancy, todaySessions, quizzes] = await Promise.all([
      prisma.student.count(),
      prisma.student.count({ where: { fullName: { not: null }, specializationId: { not: null } } }),
      prisma.group.count({ where: { active: true } }),
      prisma.group.findMany({
        where: { active: true },
        include: { _count: { select: { students: true } } },
      }),
      prisma.attendanceSession.findMany({
        where: { date: { gte: start, lt: end } },
        include: { _count: { select: { records: true } } },
        orderBy: { startsAt: 'asc' },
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

    const todayAttendance = serializeTodayAttendance(todaySessions, registered);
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
      todayAttendance: todaySessions.length > 0
        ? { present: todayAttendance.present, sessionName: todayAttendance.sessionName ?? todayAttendance.todaySessions.map((s) => s.name).join(', ') }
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
    const { start, end } = istDayBounds();

    const [registered, sessionCount, todaySessions, students, quizzes, overallInd, overallGrp, groups] =
      await Promise.all([
        prisma.student.count(),
        prisma.attendanceSession.count(),
        prisma.attendanceSession.findMany({
          where: { date: { gte: start, lt: end } },
          include: { _count: { select: { records: true } } },
          orderBy: { startsAt: 'asc' },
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
    const attendance = serializeTodayAttendance(todaySessions, registered);
    const attendancePct =
      registered > 0 && todaySessions.length > 0
        ? Math.round((attendance.present / registered) * 1000) / 10
        : null;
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
    } else if (type === 'reattempts') {
      rows = await reattemptRows();
      name = 'reattempts';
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

    await sendTabularExport(res, rows, name, format);
  } catch (err) {
    next(err);
  }
});
