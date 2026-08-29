import { ActivityType } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { activityHasGroup, activityHasIndividual, groupMax, individualMax } from './activity-caps.js';
import { filterDateBounds, inclusiveDbBounds, resolveDashboardRange } from './dashboard-reports.js';
import { AppError } from './errors.js';
import { istDateOnly, istDisplayDate, istYmd, shiftYmd } from './ist-date.js';
import { realActiveStudentWhere } from './real-student.js';
import { loadProgramWindow } from './settings.js';
import { buildReflectionBundles, groupReflectionScore } from './daily-group-score.js';

export interface HeatmapWeights {
  quiz: number;
  attendance: number;
  activity: number;
  reflection: number;
}

export interface HeatmapComponents {
  quiz: number | null;
  attendance: number | null;
  activity: number | null;
  reflection: number | null;
}

export interface HeatmapDay {
  ymd: string;
  offsetLabel: string;
  displayDate: string;
  activityApplicable: boolean;
}

export interface HeatmapCell {
  ymd: string;
  dailyScore: number | null;
  activityApplicable: boolean;
  components: HeatmapComponents;
  weights: HeatmapWeights;
}

export interface HeatmapGroupRow {
  groupId: string;
  groupName: string;
  overall: number | null;
  cells: HeatmapCell[];
}

export interface GroupDailyPerformancePayload {
  from: string;
  to: string;
  days: HeatmapDay[];
  groups: HeatmapGroupRow[];
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function mean(values: number[]) {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

function ymdKey(value: Date) {
  return istYmd(value);
}

function offsetLabel(offset: number) {
  return offset === 0 ? 'D0' : `D-${offset}`;
}

function isSundayYmd(ymd: string) {
  return istDateOnly(ymd).getUTCDay() === 0;
}

export function heatmapDayList(from: string, to: string): HeatmapDay[] {
  const days: HeatmapDay[] = [];
  let ymd = to;
  let offset = 0;
  while (ymd >= from) {
    if (!isSundayYmd(ymd)) {
      days.push({
        ymd,
        offsetLabel: offsetLabel(offset),
        displayDate: istDisplayDate(istDateOnly(ymd)),
        activityApplicable: false,
      });
      offset += 1;
    }
    if (ymd === from) break;
    ymd = shiftYmd(ymd, -1);
  }
  return days;
}

export async function parseHeatmapRange(query: Record<string, unknown>) {
  if (query.from == null || query.from === '' || query.to == null || query.to === '') {
    throw new AppError(400, 'from and to are required');
  }
  const range = await resolveDashboardRange(query);
  if (range.error) throw new AppError(400, range.error);
  if (!range.from || !range.to) throw new AppError(400, 'from and to are required');
  const start = istDateOnly(range.from).getTime();
  const end = istDateOnly(range.to).getTime();
  const days = Math.round((end - start) / 86_400_000) + 1;
  if (days < 2) {
    const window = await loadProgramWindow();
    const bounds = filterDateBounds(window);
    const windowDays = Math.round((istDateOnly(bounds.maxTo).getTime() - istDateOnly(bounds.minFrom).getTime()) / 86_400_000) + 1;
    if (windowDays >= 2) throw new AppError(400, 'Select at least two days');
  }
  return { from: range.from, to: range.to };
}

function dayWeights(hasQuiz: boolean, hasActivity: boolean, hasReflection: boolean): HeatmapWeights {
  if (hasQuiz) {
    const restCount = 1 + (hasActivity ? 1 : 0) + (hasReflection ? 1 : 0);
    const each = 60 / restCount;
    return {
      quiz: 40,
      attendance: each,
      activity: hasActivity ? each : 0,
      reflection: hasReflection ? each : 0,
    };
  }
  const restCount = 1 + (hasActivity ? 1 : 0) + (hasReflection ? 1 : 0);
  const each = 100 / restCount;
  return {
    quiz: 0,
    attendance: each,
    activity: hasActivity ? each : 0,
    reflection: hasReflection ? each : 0,
  };
}

function scorePct(score: number, max: number) {
  if (max <= 0) return 0;
  return (score / max) * 100;
}

type Member = { id: string; groupId: string };

function groupMembers(groups: { id: string; students: { id: string }[] }[]) {
  const map = new Map<string, Member[]>();
  for (const group of groups) {
    map.set(
      group.id,
      group.students.map((student) => ({ id: student.id, groupId: group.id })),
    );
  }
  return map;
}

function quizPctForGroup(
  members: Member[],
  quizzes: { id: string }[],
  attemptsByQuizStudent: Map<string, number>,
) {
  if (quizzes.length === 0) return null;
  const studentPcts: number[] = [];
  for (const member of members) {
    const pcts: number[] = [];
    for (const quiz of quizzes) {
      const pct = attemptsByQuizStudent.get(`${quiz.id}:${member.id}`);
      if (pct != null) pcts.push(pct);
    }
    if (pcts.length > 0) studentPcts.push(mean(pcts));
  }
  return studentPcts.length === 0 ? 0 : mean(studentPcts);
}

function attendancePctForGroup(members: Member[], presentIds: Set<string>) {
  if (members.length === 0) return null;
  const present = members.filter((member) => presentIds.has(member.id)).length;
  return (present / members.length) * 100;
}

function reflectionSubmissionPctForGroup(
  members: Member[],
  bundles: ReturnType<typeof buildReflectionBundles>,
) {
  if (members.length === 0 || bundles.length === 0) return 0;
  let slots = 0;
  let submitted = 0;
  for (const member of members) {
    for (const bundle of bundles) {
      slots += 1;
      if (bundle.byStudent.get(member.id)?.completed) submitted += 1;
    }
  }
  return slots === 0 ? 0 : (submitted / slots) * 100;
}

function reflectionPctForGroup(
  members: Member[],
  bundles: ReturnType<typeof buildReflectionBundles>,
) {
  const memberIds = members.map((member) => member.id);
  const result = groupReflectionScore(memberIds, bundles);
  if (!result.pending && result.score != null) return result.score;
  // Points not assigned yet — keep heatmap scores visible using submission rate.
  return reflectionSubmissionPctForGroup(members, bundles);
}

function activityPctForGroup(
  members: Member[],
  groupId: string,
  activities: {
    type: ActivityType;
    maxMarks: number;
    maxIndividualMarks: number | null;
    maxGroupMarks: number | null;
    applicableGroupIds: string[];
    individualByStudent: Map<string, number>;
    groupByGroup: Map<string, number>;
  }[],
) {
  if (activities.length === 0 || members.length === 0) return 0;
  const memberPcts = members.map((member) => {
    const perActivity = activities.map((activity) => {
      const restricted = activity.applicableGroupIds;
      if (restricted.length > 0 && !restricted.includes(groupId)) return 0;
      const parts: number[] = [];
      if (activityHasIndividual(activity.type)) {
        const marks = activity.individualByStudent.get(member.id);
        parts.push(marks == null ? 0 : scorePct(marks, individualMax(activity)));
      }
      if (activityHasGroup(activity.type)) {
        const marks = activity.groupByGroup.get(groupId);
        parts.push(marks == null ? 0 : scorePct(marks, groupMax(activity)));
      }
      return parts.length === 0 ? 0 : mean(parts);
    });
    return mean(perActivity);
  });
  return mean(memberPcts);
}

function weightedScore(components: HeatmapComponents, weights: HeatmapWeights) {
  const quiz = (components.quiz ?? 0) * (weights.quiz / 100);
  const attendance = (components.attendance ?? 0) * (weights.attendance / 100);
  const reflection = (components.reflection ?? 0) * (weights.reflection / 100);
  const activity = (components.activity ?? 0) * (weights.activity / 100);
  return round1(quiz + attendance + reflection + activity);
}

function overallMean(cells: HeatmapCell[]) {
  const scores = cells.map((cell) => cell.dailyScore).filter((value): value is number => value != null);
  if (scores.length === 0) return null;
  return round1(mean(scores));
}

function latestDaily(cells: HeatmapCell[]) {
  for (const cell of cells) {
    if (cell.dailyScore != null) return cell.dailyScore;
  }
  return -1;
}

function compareRows(a: HeatmapGroupRow, b: HeatmapGroupRow) {
  const aOverall = a.overall ?? -1;
  const bOverall = b.overall ?? -1;
  if (bOverall !== aOverall) return bOverall - aOverall;
  const byLatest = latestDaily(b.cells) - latestDaily(a.cells);
  if (byLatest !== 0) return byLatest;
  return a.groupName.localeCompare(b.groupName);
}

export async function loadGroupDailyPerformance(from: string, to: string): Promise<GroupDailyPerformancePayload> {
  const days = heatmapDayList(from, to);
  const bounds = inclusiveDbBounds(from, to);

  const [groups, quizzes, sessions, reflections, activities] = await Promise.all([
    prisma.group.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        students: { where: realActiveStudentWhere, select: { id: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.quiz.findMany({
      where: { scheduledDate: { gte: bounds.start, lt: bounds.end }, status: { in: ['published', 'closed'] } },
      select: { id: true, scheduledDate: true },
    }),
    prisma.attendanceSession.findMany({
      where: { date: { gte: bounds.start, lt: bounds.end } },
      select: {
        id: true,
        date: true,
        records: {
          where: { status: 'present', student: realActiveStudentWhere },
          select: { studentId: true },
        },
      },
    }),
    prisma.reflection.findMany({
      where: { scheduledDate: { gte: bounds.start, lt: bounds.end }, status: { in: ['published', 'closed'] } },
      select: {
        id: true,
        scheduledDate: true,
        maxPoints: true,
        submissions: {
          where: { student: realActiveStudentWhere },
          select: { studentId: true, points: true, completedAt: true },
        },
      },
    }),
    prisma.activity.findMany({
      where: { activityDate: { gte: bounds.start, lt: bounds.end }, status: { not: 'draft' } },
      select: {
        id: true,
        type: true,
        activityDate: true,
        maxMarks: true,
        maxIndividualMarks: true,
        maxGroupMarks: true,
        applicableGroups: { select: { groupId: true } },
        individualScores: { select: { studentId: true, marks: true } },
        groupScores: { select: { groupId: true, marks: true } },
      },
    }),
  ]);

  const quizIds = quizzes.map((quiz) => quiz.id);
  const attempts =
    quizIds.length === 0
      ? []
      : await prisma.quizAttempt.findMany({
          where: {
            quizId: { in: quizIds },
            isAuthoritative: true,
            status: { in: ['submitted', 'auto_submitted'] },
            student: realActiveStudentWhere,
          },
          select: { quizId: true, studentId: true, score: true, maxScore: true },
        });

  const quizzesByDay = new Map<string, typeof quizzes>();
  for (const quiz of quizzes) {
    const key = ymdKey(quiz.scheduledDate);
    const list = quizzesByDay.get(key) ?? [];
    list.push(quiz);
    quizzesByDay.set(key, list);
  }

  const attemptsByQuizStudent = new Map<string, number>();
  for (const attempt of attempts) {
    if (attempt.maxScore <= 0) continue;
    attemptsByQuizStudent.set(`${attempt.quizId}:${attempt.studentId}`, scorePct(attempt.score, attempt.maxScore));
  }

  const sessionsByDay = new Map<string, typeof sessions>();
  const presentByDay = new Map<string, Set<string>>();
  for (const session of sessions) {
    const key = ymdKey(session.date);
    const list = sessionsByDay.get(key) ?? [];
    list.push(session);
    sessionsByDay.set(key, list);
    const present = presentByDay.get(key) ?? new Set<string>();
    for (const record of session.records) present.add(record.studentId);
    presentByDay.set(key, present);
  }

  const reflectionsByDay = new Map<string, typeof reflections>();
  for (const reflection of reflections) {
    const key = ymdKey(reflection.scheduledDate);
    const list = reflectionsByDay.get(key) ?? [];
    list.push(reflection);
    reflectionsByDay.set(key, list);
  }
  const reflectionBundlesByDay = new Map<string, ReturnType<typeof buildReflectionBundles>>();
  for (const [key, dayReflections] of reflectionsByDay) {
    reflectionBundlesByDay.set(key, buildReflectionBundles(dayReflections));
  }

  const activitiesByDay = new Map<
    string,
    {
      type: ActivityType;
      maxMarks: number;
      maxIndividualMarks: number | null;
      maxGroupMarks: number | null;
      applicableGroupIds: string[];
      individualByStudent: Map<string, number>;
      groupByGroup: Map<string, number>;
    }[]
  >();
  for (const activity of activities) {
    const key = ymdKey(activity.activityDate);
    const list = activitiesByDay.get(key) ?? [];
    list.push({
      type: activity.type,
      maxMarks: activity.maxMarks,
      maxIndividualMarks: activity.maxIndividualMarks,
      maxGroupMarks: activity.maxGroupMarks,
      applicableGroupIds: activity.applicableGroups.map((row) => row.groupId),
      individualByStudent: new Map(activity.individualScores.map((row) => [row.studentId, row.marks])),
      groupByGroup: new Map(activity.groupScores.map((row) => [row.groupId, row.marks])),
    });
    activitiesByDay.set(key, list);
  }

  for (const day of days) {
    day.activityApplicable = (activitiesByDay.get(day.ymd) ?? []).length > 0;
  }

  const membersByGroup = groupMembers(groups);
  const rows: HeatmapGroupRow[] = groups.map((group) => {
    const members = membersByGroup.get(group.id) ?? [];
    const cells = days.map((day) => {
      const hasQuiz = (quizzesByDay.get(day.ymd) ?? []).length > 0;
      const hasAttendance = (sessionsByDay.get(day.ymd) ?? []).length > 0;
      const hasReflection = (reflectionsByDay.get(day.ymd) ?? []).length > 0;
      const activityApplicable = day.activityApplicable;
      const weights = dayWeights(hasQuiz, activityApplicable, hasReflection);
      if (!hasAttendance) {
        return {
          ymd: day.ymd,
          dailyScore: null,
          activityApplicable,
          components: { quiz: null, attendance: null, activity: null, reflection: null },
          weights,
        };
      }
      const quizRaw = hasQuiz ? (quizPctForGroup(members, quizzesByDay.get(day.ymd) ?? [], attemptsByQuizStudent) ?? 0) : null;
      const attendanceRaw = attendancePctForGroup(members, presentByDay.get(day.ymd) ?? new Set()) ?? 0;
      const reflectionRaw = hasReflection
        ? reflectionPctForGroup(members, reflectionBundlesByDay.get(day.ymd) ?? [])
        : null;
      const activityRaw = activityApplicable
        ? activityPctForGroup(members, group.id, activitiesByDay.get(day.ymd) ?? [])
        : null;
      const components: HeatmapComponents = {
        quiz: quizRaw == null ? null : round1(quizRaw),
        attendance: round1(attendanceRaw),
        activity: activityRaw == null ? null : round1(activityRaw),
        reflection: reflectionRaw == null ? null : round1(reflectionRaw),
      };
      return {
        ymd: day.ymd,
        dailyScore: weightedScore(
          { quiz: quizRaw, attendance: attendanceRaw, activity: activityRaw, reflection: reflectionRaw },
          weights,
        ),
        activityApplicable,
        components,
        weights,
      };
    });
    return {
      groupId: group.id,
      groupName: group.name,
      overall: overallMean(cells),
      cells,
    };
  });

  rows.sort(compareRows);
  return { from, to, days, groups: rows };
}
