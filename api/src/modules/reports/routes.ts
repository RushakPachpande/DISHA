import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { sendTabularExport } from '../../lib/tabular-export.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { dailyGroup, dailyIndividual, overallGroup, overallIndividual } from '../../lib/leaderboard.js';
import { istDayBounds, istYmd, istDisplayDate, istDisplayDateTime } from '../../lib/ist-date.js';
import { pickLiveOrLatestSession } from '../../lib/attendance.js';
import { attemptCorrectWrong } from '../../lib/quiz-export.js';
import { reviewStatusLabel } from '../../lib/reflection-grading.js';
import { realActiveStudentWhere, realPresentAttendanceWhere, realStudentWhere } from '../../lib/real-student.js';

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
    where: realStudentWhere,
    include: {
      specialization: true,
      college: true,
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
    medicalCondition: s.medicalCondition ?? '',
    specialization: s.specialization?.name ?? '',
    college: s.college?.name ?? '',
    group: s.group?.name ?? '',
    groupSelectedAt: s.groupSelectedAt ? istDisplayDateTime(s.groupSelectedAt) : '',
    attendanceCount: s.attendanceRecords.filter((r) => r.status === 'present').length,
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
    where: realStudentWhere,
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
      row[`${day} - ${session.name} source`] = record?.source === 'admin' ? 'Admin' : present ? 'QR' : '';
    }
    return row;
  });
}

async function quizRows() {
  const [attempts, grants] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: { isAuthoritative: true, student: realStudentWhere },
      include: {
        student: { include: { group: true } },
        quiz: true,
        responses: { select: { isCorrect: true } },
      },
      orderBy: { startedAt: 'asc' },
    }),
    prisma.reattemptGrant.findMany({
      where: { student: realStudentWhere },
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
    where: { student: realStudentWhere },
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
    include: { students: { where: realStudentWhere } },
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

function pct(marks: number, maxMarks: number) {
  return maxMarks > 0 ? Math.round((marks / maxMarks) * 1000) / 10 : 0;
}

async function activityMarksRows() {
  const [individual, group] = await Promise.all([
    prisma.individualActivityScore.findMany({
      where: { student: realStudentWhere },
      include: {
        activity: true,
        student: { include: { group: { select: { code: true, name: true } } } },
      },
      orderBy: [{ activity: { activityDate: 'asc' } }, { marks: 'desc' }],
    }),
    prisma.groupActivityScore.findMany({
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

async function studentPerformanceRows() {
  const overall = await overallIndividual();
  return overall.map((r) => ({
    Student: r.fullName,
    Email: r.email,
    Group: r.groupName ?? '',
    'Quiz Points': r.quizPoints,
    'Individual Activity Points': r.activityPoints,
    Total: r.score,
    Rank: r.rank,
  }));
}

async function groupPerformanceRows() {
  const overall = await overallGroup();
  return overall.map((r) => ({
    Group: r.groupName,
    'Students Points': r.memberPoints,
    'Quiz Points': r.quizPoints,
    'Group Activity Points': r.activityPoints,
    Total: r.score,
    Rank: r.rank,
    Members: r.memberCount,
  }));
}

async function activityPerformanceRows(activityId?: string) {
  const activities = await prisma.activity.findMany({
    where: activityId ? { id: activityId } : undefined,
    orderBy: { activityDate: 'asc' },
  });
  const rows: Record<string, unknown>[] = [];

  for (const activity of activities) {
    if (activity.type === 'individual') {
      const scores = await prisma.individualActivityScore.findMany({
        where: { activityId: activity.id, student: realStudentWhere },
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
        where: { activityId: activity.id },
        include: {
          group: { include: { _count: { select: { students: { where: realActiveStudentWhere } } } } },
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

async function reflectionGradingRows(reflectionId?: string) {
  const reflections = await prisma.reflection.findMany({
    where: reflectionId ? { id: reflectionId } : undefined,
    include: {
      questions: { orderBy: { orderIndex: 'asc' } },
      submissions: {
        where: { student: realStudentWhere },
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
      prisma.student.count({ where: realStudentWhere }),
      prisma.student.count({
        where: {
          ...realStudentWhere,
          fullName: { not: null },
          specializationId: { not: null },
          collegeId: { not: null },
        },
      }),
      prisma.group.count({ where: { active: true } }),
      prisma.group.findMany({
        where: { active: true },
        include: { _count: { select: { students: { where: realStudentWhere } } } },
      }),
      prisma.attendanceSession.findMany({
        where: { date: { gte: start, lt: end } },
        include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
        orderBy: { startsAt: 'asc' },
      }),
      prisma.quiz.findMany({
        where: { scheduledDate: { gte: start, lt: end }, status: { in: ['published', 'closed'] } },
        include: {
          attempts: { where: { isAuthoritative: true, student: realStudentWhere } },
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
        prisma.student.count({ where: realStudentWhere }),
        prisma.attendanceSession.count(),
        prisma.attendanceSession.findMany({
          where: { date: { gte: start, lt: end } },
          include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
          orderBy: { startsAt: 'asc' },
        }),
        studentRows(),
        prisma.quiz.findMany({
          where: { status: { in: ['published', 'closed'] } },
          include: {
            attempts: {
              where: {
                isAuthoritative: true,
                status: { in: ['submitted', 'auto_submitted'] },
                student: realStudentWhere,
              },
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
          date: istYmd(q.scheduledDate),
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
      const overall = await overallIndividual();
      rows = overall.map(({ groupQuizPoints: _groupQuizPoints, ...row }) => row);
      name = 'overall-individual';
    } else if (type === 'overall-group') {
      rows = await overallGroup();
      name = 'overall-group';
    } else if (type === 'activity-marks') {
      rows = await activityMarksRows();
      name = 'activity-marks';
    } else if (type === 'student-performance') {
      rows = await studentPerformanceRows();
      name = 'student-performance';
    } else if (type === 'group-performance') {
      rows = await groupPerformanceRows();
      name = 'group-performance';
    } else if (type === 'activity-performance') {
      const activityId = String(req.query.activityId ?? '');
      rows = await activityPerformanceRows(activityId || undefined);
      name = 'activity-performance';
    } else if (type === 'reflection-grading') {
      const reflectionId = String(req.query.reflectionId ?? '');
      rows = await reflectionGradingRows(reflectionId || undefined);
      name = 'reflection-grading';
    }

    await sendTabularExport(res, rows, name, format);
  } catch (err) {
    next(err);
  }
});
