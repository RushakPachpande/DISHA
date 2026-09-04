import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { istYmd } from './ist-date.js';
import { groupMemberBoardPoints } from './leaderboard-math.js';

const activitySelect = {
  id: true,
  name: true,
  type: true,
  maxMarks: true,
  maxIndividualMarks: true,
  maxGroupMarks: true,
  activityDate: true,
  countsForLeaderboard: true,
  visibleToStudents: true,
} as const;

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

export async function buildStudentScoreHistory(
  studentId: string,
  options: { revealScores?: boolean; includeHiddenActivities?: boolean } = {},
) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { id: true, fullName: true, email: true, groupId: true, courseId: true },
  });
  if (!student) throw new AppError(404, 'Student not found');

  const courseFilter = student.courseId ? { courseId: student.courseId } : {};
  const activityWhere = options.includeHiddenActivities
    ? { ...courseFilter, type: { in: ['individual' as const, 'both' as const] } }
    : { ...courseFilter, type: { in: ['individual' as const, 'both' as const] }, visibleToStudents: true };
  const groupActivityWhere = options.includeHiddenActivities
    ? { ...courseFilter, type: { in: ['group' as const, 'both' as const] } }
    : { ...courseFilter, type: { in: ['group' as const, 'both' as const] }, visibleToStudents: true };

  const [attempts, individualScores, groupScores] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: {
        studentId,
        isAuthoritative: true,
        disqualified: false,
        status: { in: ['submitted', 'auto_submitted', 'in_progress'] },
        quiz: courseFilter,
      },
      include: { quiz: true },
      orderBy: { startedAt: 'desc' },
    }),
    prisma.individualActivityScore.findMany({
      where: { studentId, activity: activityWhere },
      include: { activity: { select: activitySelect } },
      orderBy: { updatedAt: 'desc' },
    }),
    student.groupId
      ? prisma.groupActivityScore.findMany({
          where: { groupId: student.groupId, activity: groupActivityWhere },
          include: {
            activity: { select: activitySelect },
            group: { select: { id: true, name: true, code: true } },
          },
          orderBy: { updatedAt: 'desc' },
        })
      : Promise.resolve([]),
  ]);

  const quizEntries = attempts.map((a) => {
    const occurredAt = a.submittedAt ?? a.startedAt;
    const scoreHidden = options.revealScores ? false : !a.quiz.scoreVisible;
    return {
      id: `quiz:${a.id}`,
      kind: 'quiz' as const,
      title: a.quiz.name,
      marks: scoreHidden ? null : a.score,
      maxMarks: a.maxScore,
      scoreHidden,
      countsForLeaderboard: true,
      countsForGroupLeaderboard: a.quiz.countsForGroupLeaderboard,
      status: a.status,
      occurredAt,
      recordedAt: a.submittedAt ?? a.updatedAt,
      activityDate: istYmd(a.quiz.scheduledDate),
      groupName: null as string | null,
      remarks: null as string | null,
    };
  });

  const individualEntries = individualScores.map((s) => ({
    id: `activity:${s.id}`,
    kind: 'individual_activity' as const,
    title: s.activity.name,
    marks: s.marks,
    maxMarks: s.activity.maxIndividualMarks ?? s.activity.maxMarks,
    scoreHidden: false,
    countsForLeaderboard: s.activity.countsForLeaderboard,
    status: null as string | null,
    occurredAt: s.updatedAt,
    recordedAt: s.updatedAt,
    activityDate: istYmd(s.activity.activityDate),
    groupName: null as string | null,
    remarks: s.remarks,
  }));

  const groupEntries = groupScores.map((s) => ({
    id: `group-activity:${s.id}`,
    kind: 'group_activity' as const,
    title: s.activity.name,
    marks: s.marks,
    maxMarks: s.activity.maxGroupMarks ?? s.activity.maxMarks,
    scoreHidden: false,
    countsForLeaderboard: s.activity.countsForLeaderboard,
    status: null as string | null,
    occurredAt: s.updatedAt,
    recordedAt: s.updatedAt,
    activityDate: istYmd(s.activity.activityDate),
    groupName: s.group.name,
    remarks: s.remarks,
  }));

  const entries = [...quizEntries, ...individualEntries, ...groupEntries].sort(
    (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime(),
  );

  const quizPoints = quizEntries.reduce(
    (sum, e) => sum + (e.scoreHidden || e.marks == null ? 0 : e.marks),
    0,
  );
  const groupQuizPoints = quizEntries.reduce(
    (sum, e) =>
      sum + (e.scoreHidden || e.marks == null || !e.countsForGroupLeaderboard ? 0 : e.marks),
    0,
  );
  const activityPoints = individualEntries
    .filter((e) => e.countsForLeaderboard)
    .reduce((sum, e) => sum + (e.marks ?? 0), 0);

  return {
    student: { id: student.id, fullName: displayName(student.fullName, student.email), email: student.email },
    summary: {
      quizPoints,
      groupQuizPoints,
      activityPoints,
      total: quizPoints + activityPoints,
    },
    attempts: attempts.map((a) => {
      const scoreHidden = options.revealScores ? false : !a.quiz.scoreVisible;
      return {
        id: a.id,
        quizId: a.quizId,
        quizName: a.quiz.name,
        scheduledDate: istYmd(a.quiz.scheduledDate),
        status: a.status,
        score: scoreHidden ? null : a.score,
        maxScore: a.maxScore,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        scoreHidden,
      };
    }),
    activities: individualEntries.map((e) => ({
      id: e.id.replace(/^activity:/, ''),
      name: e.title,
      marks: e.marks,
      maxMarks: e.maxMarks,
      activityDate: e.activityDate,
      recordedAt: e.recordedAt,
      countsForLeaderboard: e.countsForLeaderboard,
      remarks: e.remarks ?? null,
    })),
    groupActivities: groupEntries.map((e) => ({
      id: e.id.replace(/^group-activity:/, ''),
      name: e.title,
      marks: e.marks,
      maxMarks: e.maxMarks,
      activityDate: e.activityDate,
      recordedAt: e.recordedAt,
      countsForLeaderboard: e.countsForLeaderboard,
      groupName: e.groupName,
      remarks: e.remarks ?? null,
    })),
    entries,
  };
}

export async function buildGroupScoreHistory(groupId: string) {
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: {
      id: true,
      name: true,
      code: true,
      courseId: true,
      students: {
        where: { isActive: true, isGhost: false },
        select: { id: true, fullName: true, email: true },
        orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
      },
    },
  });
  if (!group) throw new AppError(404, 'Group not found');

  const [members, groupScores] = await Promise.all([
    Promise.all(
      group.students.map((student) =>
        buildStudentScoreHistory(student.id, { revealScores: true, includeHiddenActivities: true }),
      ),
    ),
    prisma.groupActivityScore.findMany({
      where: {
        groupId,
        activity: {
          ...(group.courseId ? { courseId: group.courseId } : {}),
          type: { in: ['group', 'both'] },
        },
      },
      include: { activity: { select: activitySelect } },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  const groupActivities = groupScores.map((s) => ({
    id: s.id,
    name: s.activity.name,
    marks: s.marks,
    maxMarks: s.activity.maxGroupMarks ?? s.activity.maxMarks,
    activityDate: istYmd(s.activity.activityDate),
    recordedAt: s.updatedAt,
    countsForLeaderboard: s.activity.countsForLeaderboard,
    groupName: group.name,
    remarks: s.remarks,
  }));

  const memberPoints = members.reduce(
    (sum, member) =>
      sum + groupMemberBoardPoints(member.summary.groupQuizPoints, member.summary.activityPoints),
    0,
  );
  const activityPoints = groupActivities
    .filter((entry) => entry.countsForLeaderboard)
    .reduce((sum, entry) => sum + entry.marks, 0);

  const attempts = members.flatMap((member) =>
    member.attempts.map((attempt) => ({
      ...attempt,
      studentId: member.student.id,
      studentName: member.student.fullName,
    })),
  );
  const activities = members.flatMap((member) =>
    member.activities.map((entry) => ({
      ...entry,
      studentId: member.student.id,
      studentName: member.student.fullName,
    })),
  );

  return {
    group: { id: group.id, name: group.name, code: group.code },
    summary: {
      quizPoints: members.reduce((sum, member) => sum + member.summary.groupQuizPoints, 0),
      activityPoints,
      memberPoints,
      total: memberPoints + activityPoints,
    },
    members: members.map((member) => ({
      studentId: member.student.id,
      fullName: member.student.fullName,
      email: member.student.email,
      quizPoints: member.summary.groupQuizPoints,
      activityPoints: member.summary.activityPoints,
      total: member.summary.groupQuizPoints + member.summary.activityPoints,
    })),
    attempts,
    activities,
    groupActivities,
  };
}
