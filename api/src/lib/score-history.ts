import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { istYmd } from './ist-date.js';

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

function compareByDateAsc(a: string, b: string) {
  return a.localeCompare(b);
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
  if (!student.courseId) throw new AppError(400, 'Student program is not configured');

  const courseFilter = { courseId: student.courseId };
  const activityWhere = options.includeHiddenActivities
    ? { ...courseFilter, type: { in: ['individual' as const, 'both' as const] } }
    : {
        ...courseFilter,
        type: { in: ['individual' as const, 'both' as const] },
        visibleToStudents: true,
      };
  const groupActivityWhere = options.includeHiddenActivities
    ? { ...courseFilter, type: { in: ['group' as const, 'both' as const] } }
    : {
        ...courseFilter,
        type: { in: ['group' as const, 'both' as const] },
        visibleToStudents: true,
      };

  const [attempts, individualScores, groupScores, reflectionSubmissions] = await Promise.all([
    prisma.quizAttempt.findMany({
      where: {
        studentId,
        isAuthoritative: true,
        disqualified: false,
        status: { in: ['submitted', 'auto_submitted', 'in_progress'] },
        quiz: courseFilter,
      },
      include: { quiz: true },
      orderBy: { quiz: { scheduledDate: 'asc' } },
    }),
    prisma.individualActivityScore.findMany({
      where: { studentId, activity: activityWhere },
      include: { activity: { select: activitySelect } },
      orderBy: { activity: { activityDate: 'asc' } },
    }),
    student.groupId
      ? prisma.groupActivityScore.findMany({
          where: { groupId: student.groupId, activity: groupActivityWhere },
          include: {
            activity: { select: activitySelect },
            group: { select: { id: true, name: true, code: true } },
          },
          orderBy: { activity: { activityDate: 'asc' } },
        })
      : Promise.resolve([]),
    prisma.reflectionSubmission.findMany({
      where: {
        studentId,
        completedAt: { not: null },
        points: { not: null },
        reflection: {
          ...courseFilter,
          status: { in: ['published', 'closed'] },
        },
      },
      include: {
        reflection: {
          select: { id: true, title: true, scheduledDate: true, maxPoints: true },
        },
      },
      orderBy: { reflection: { scheduledDate: 'asc' } },
    }),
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

  const reflectionEntries = reflectionSubmissions.map((s) => ({
    id: `reflection:${s.id}`,
    kind: 'reflection' as const,
    title: s.reflection.title,
    marks: s.points,
    maxMarks: s.reflection.maxPoints,
    scoreHidden: false,
    countsForLeaderboard: true,
    status: s.completedAt ? 'completed' : 'submitted',
    occurredAt: s.completedAt ?? s.submittedAt,
    recordedAt: s.completedAt ?? s.submittedAt,
    activityDate: istYmd(s.reflection.scheduledDate),
    groupName: null as string | null,
    remarks: null as string | null,
  }));

  const entries = [
    ...quizEntries,
    ...individualEntries,
    ...groupEntries,
    ...reflectionEntries,
  ].sort((a, b) => {
    const byDate = compareByDateAsc(a.activityDate, b.activityDate);
    if (byDate !== 0) return byDate;
    return new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime();
  });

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
  const reflectionPoints = reflectionEntries.reduce((sum, e) => sum + (e.marks ?? 0), 0);

  return {
    student: {
      id: student.id,
      fullName: displayName(student.fullName, student.email),
      email: student.email,
    },
    summary: {
      quizPoints,
      groupQuizPoints,
      activityPoints,
      reflectionPoints,
      total: quizPoints + activityPoints + reflectionPoints,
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
    reflections: reflectionEntries.map((e) => ({
      id: e.id.replace(/^reflection:/, ''),
      title: e.title,
      points: e.marks ?? 0,
      maxPoints: e.maxMarks,
      scheduledDate: e.activityDate,
      status: e.status,
      submittedAt: e.recordedAt,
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
  if (!group.courseId) throw new AppError(400, 'Group program is not configured');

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
          courseId: group.courseId,
          type: { in: ['group', 'both'] },
        },
      },
      include: { activity: { select: activitySelect } },
      orderBy: { activity: { activityDate: 'asc' } },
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
      sum +
      member.summary.groupQuizPoints +
      member.summary.activityPoints +
      member.summary.reflectionPoints,
    0,
  );
  const activityPoints = groupActivities
    .filter((entry) => entry.countsForLeaderboard)
    .reduce((sum, entry) => sum + entry.marks, 0);

  const attempts = members
    .flatMap((member) =>
      member.attempts.map((attempt) => ({
        ...attempt,
        studentId: member.student.id,
        studentName: member.student.fullName,
      })),
    )
    .sort((a, b) => compareByDateAsc(a.scheduledDate, b.scheduledDate));
  const activities = members
    .flatMap((member) =>
      member.activities.map((entry) => ({
        ...entry,
        studentId: member.student.id,
        studentName: member.student.fullName,
      })),
    )
    .sort((a, b) => compareByDateAsc(a.activityDate, b.activityDate));
  const reflections = members
    .flatMap((member) =>
      member.reflections.map((entry) => ({
        ...entry,
        studentId: member.student.id,
        studentName: member.student.fullName,
      })),
    )
    .sort((a, b) => compareByDateAsc(a.scheduledDate, b.scheduledDate));

  return {
    group: { id: group.id, name: group.name, code: group.code },
    summary: {
      quizPoints: members.reduce((sum, member) => sum + member.summary.groupQuizPoints, 0),
      activityPoints,
      reflectionPoints: members.reduce((sum, member) => sum + member.summary.reflectionPoints, 0),
      memberPoints,
      total: memberPoints + activityPoints,
    },
    members: members.map((member) => ({
      studentId: member.student.id,
      fullName: member.student.fullName,
      email: member.student.email,
      quizPoints: member.summary.groupQuizPoints,
      activityPoints: member.summary.activityPoints,
      reflectionPoints: member.summary.reflectionPoints,
      total:
        member.summary.groupQuizPoints +
        member.summary.activityPoints +
        member.summary.reflectionPoints,
    })),
    attempts,
    activities,
    reflections,
    groupActivities,
  };
}
