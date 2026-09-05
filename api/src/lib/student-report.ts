import { prisma } from './prisma.js';
import {
  ensureDailyScoresForDates,
  listReportableYmds,
  type MetricCell,
} from './daily-score-engine.js';
import { mean, round1, scoreStatus, type ScoreStatus } from './daily-group-score.js';
import { registeredScope, inclusiveInstantBounds, courseIdsFrom } from './dashboard-reports.js';
import { AppError } from './errors.js';
import { istDateOnly, istDisplayDate, istYmd, shiftYmd, ymdDayBounds } from './ist-date.js';
import { overallAttendanceRange } from './attendance-report-math.js';
import { loadProgramWindow } from './settings.js';
import { type ProgramFilter, type ProgramScope } from './program-scope.js';

export type AttendanceFilter = 'all' | 'present' | 'absent';

export type StudentReportMetricCell = MetricCell;

export interface StudentReportRow {
  studentId: string;
  studentName: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  mentorId: string | null;
  mentorName: string | null;
  registeredAt: string;
  attendance: StudentReportMetricCell;
  reflection: StudentReportMetricCell;
  quiz: StudentReportMetricCell;
  quizMarks: number | null;
  quizMax: number | null;
  activity: StudentReportMetricCell;
  activityMarks: number | null;
  activityMax: number | null;
  reflectionMarks: number | null;
  reflectionMax: number | null;
  total: StudentReportMetricCell;
  status: ScoreStatus;
}

export interface StudentReportKpis {
  totalStudents: number;
  daysInRange: number;
  goodCount: number;
  cautionCount: number;
  laggingCount: number;
  pendingCount: number;
}

export interface StudentReportPayload {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  groupId: string | null;
  mentorId: string | null;
  kpis: StudentReportKpis;
  students: StudentReportRow[];
  mentors: { id: string; name: string }[];
}

export interface StudentReportQuery {
  from: string;
  to: string;
  groupId?: string;
  mentorId?: string;
  q?: string;
}

export type AttendanceDayMark = 'present' | 'absent' | 'na';
export type ReflectionDayMark = 'submitted' | 'not_submitted' | 'pending' | 'na';
export type QuizDayMark = 'attempted' | 'not_attempted' | 'na';
export type ActivityDayMark = 'participated' | 'not_participated' | 'pending' | 'na';

export interface StudentPerformanceDayRow {
  ymd: string;
  displayDate: string;
  weekday: string;
  attendanceMark: AttendanceDayMark;
  reflectionMark: ReflectionDayMark;
  quizMark: QuizDayMark;
  activityMark: ActivityDayMark;
}

export interface StudentPerformanceHistory {
  studentId: string;
  name: string;
  email: string;
  groupName: string | null;
  registeredAt: string;
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  days: StudentPerformanceDayRow[];
}

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

function metricCell(applicable: boolean, pending: boolean, value: number | null): MetricCell {
  if (!applicable) return { kind: 'na', value: null };
  if (pending) return { kind: 'pending', value: null };
  return { kind: 'value', value: value == null ? null : round1(value) };
}

function weekdayLong(ymd: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(
    istDateOnly(ymd),
  );
}

function displayDay(ymd: string) {
  return istDisplayDate(istDateOnly(ymd));
}

function exportMetric(cell: MetricCell) {
  if (cell.kind === 'value') return cell.value ?? '';
  return cell.kind;
}

type DailyRow = {
  studentId: string;
  attendanceApplicable: boolean;
  attendanceScore: number | null;
  reflectionApplicable: boolean;
  reflectionScore: number | null;
  reflectionPending: boolean;
  reflectionMarks: number | null;
  reflectionMax: number | null;
  quizApplicable: boolean;
  quizScore: number | null;
  quizMarks: number | null;
  quizMax: number | null;
  activityApplicable: boolean;
  activityPending: boolean;
  activityScore: number | null;
  activityMarks: number | null;
  activityMax: number | null;
  dailyScore: number | null;
  status: ScoreStatus;
  date: Date;
};

function aggregateMetric(
  days: DailyRow[],
  applicable: (row: DailyRow) => boolean,
  pending: (row: DailyRow) => boolean,
  value: (row: DailyRow) => number | null,
): MetricCell {
  const relevant = days.filter(applicable);
  if (relevant.length === 0) return metricCell(false, false, null);
  const valued = relevant.filter((row) => !pending(row) && value(row) != null);
  if (valued.length === 0) {
    const allPending = relevant.every(pending);
    return metricCell(true, allPending, null);
  }
  return metricCell(true, false, mean(valued.map((row) => value(row)!)));
}

function sumMarks(
  days: DailyRow[],
  getMarks: (row: DailyRow) => number | null,
  getMax: (row: DailyRow) => number | null,
) {
  let marks = 0;
  let max = 0;
  let any = false;
  for (const row of days) {
    const m = getMarks(row);
    const x = getMax(row);
    if (m != null && x != null && x > 0) {
      marks += m;
      max += x;
      any = true;
    }
  }
  return any
    ? { marks: round1(marks), max: round1(max) }
    : { marks: null as number | null, max: null as number | null };
}

function aggregateStudentDays(days: DailyRow[]) {
  const attendance = aggregateMetric(
    days,
    (row) => row.attendanceApplicable,
    () => false,
    (row) => row.attendanceScore,
  );
  const reflection = aggregateMetric(
    days,
    (row) => row.reflectionApplicable,
    (row) => row.reflectionPending,
    (row) => row.reflectionScore,
  );
  const quiz = aggregateMetric(
    days,
    (row) => row.quizApplicable,
    () => false,
    (row) => row.quizScore,
  );
  const activity = aggregateMetric(
    days,
    (row) => row.activityApplicable,
    (row) => row.activityPending,
    (row) => row.activityScore,
  );
  const total = aggregateMetric(
    days,
    () => true,
    (row) => row.status === 'pending' || row.dailyScore == null,
    (row) => row.dailyScore,
  );
  const quizMarks = sumMarks(
    days.filter((row) => row.quizApplicable),
    (row) => row.quizMarks,
    (row) => row.quizMax,
  );
  const activityMarks = sumMarks(
    days.filter((row) => row.activityApplicable && !row.activityPending),
    (row) => row.activityMarks,
    (row) => row.activityMax,
  );
  const reflectionMarks = sumMarks(
    days.filter((row) => row.reflectionApplicable && !row.reflectionPending),
    (row) => row.reflectionMarks,
    (row) => row.reflectionMax,
  );
  const status = scoreStatus(total.kind === 'value' ? total.value : null);
  return {
    attendance,
    reflection,
    quiz,
    quizMarks: quizMarks.marks,
    quizMax: quizMarks.max,
    activity,
    activityMarks: activityMarks.marks,
    activityMax: activityMarks.max,
    reflectionMarks: reflectionMarks.marks,
    reflectionMax: reflectionMarks.max,
    total,
    status,
    dailyScore: total.kind === 'value' ? total.value : null,
  };
}

function attendanceMark(row: DailyRow | undefined): AttendanceDayMark {
  if (!row?.attendanceApplicable) return 'na';
  return row.attendanceScore === 100 ? 'present' : 'absent';
}

function reflectionMark(row: DailyRow | undefined): ReflectionDayMark {
  if (!row?.reflectionApplicable) return 'na';
  if (row.reflectionPending) return 'pending';
  if (row.reflectionMarks != null && row.reflectionMarks > 0) return 'submitted';
  if (row.reflectionScore != null && row.reflectionScore > 0) return 'submitted';
  return 'not_submitted';
}

function quizMark(row: DailyRow | undefined): QuizDayMark {
  if (!row?.quizApplicable) return 'na';
  return row.quizMarks != null ? 'attempted' : 'not_attempted';
}

function activityMark(row: DailyRow | undefined): ActivityDayMark {
  if (!row?.activityApplicable) return 'na';
  if (row.activityPending) return 'pending';
  return row.activityMarks != null ? 'participated' : 'not_participated';
}

function mapDayRow(ymd: string, row: DailyRow | undefined): StudentPerformanceDayRow {
  return {
    ymd,
    displayDate: displayDay(ymd),
    weekday: weekdayLong(ymd),
    attendanceMark: attendanceMark(row),
    reflectionMark: reflectionMark(row),
    quizMark: quizMark(row),
    activityMark: activityMark(row),
  };
}

export function parseAttendanceFilter(raw: unknown): AttendanceFilter | null {
  if (raw == null || raw === '' || raw === 'all') return 'all';
  const value = String(raw);
  if (value === 'present' || value === 'absent') return value;
  return null;
}

export function filterStudentReportRows(rows: StudentReportRow[], opts: { q?: string }) {
  const term = opts.q?.trim().toLowerCase() ?? '';
  if (!term) return rows;
  return rows.filter((row) => {
    const hay =
      `${row.studentName} ${row.email} ${row.groupName ?? ''} ${row.mentorName ?? ''}`.toLowerCase();
    return hay.includes(term);
  });
}

function studentExportRow(row: StudentReportRow) {
  return {
    student: row.studentName,
    email: row.email,
    group: row.groupName ?? '',
    mentor: row.mentorName ?? '',
    registrationDate: row.registeredAt,
    attendancePct: exportMetric(row.attendance),
    reflectionPct: exportMetric(row.reflection),
    quizPct: exportMetric(row.quiz),
    quizMarks: row.quizMarks ?? '',
    quizMax: row.quizMax ?? '',
    activityPct: exportMetric(row.activity),
    activityMarks: row.activityMarks ?? '',
    activityMax: row.activityMax ?? '',
    reflectionMarks: row.reflectionMarks ?? '',
    reflectionMax: row.reflectionMax ?? '',
    totalPct: exportMetric(row.total),
    status: row.status,
  };
}

export function studentReportExportSheets(
  payload: StudentReportPayload,
  filtered: StudentReportRow[],
) {
  const rangeLabel =
    payload.from === payload.to
      ? payload.displayFrom
      : `${payload.displayFrom} – ${payload.displayTo}`;
  const { kpis } = payload;
  return [
    {
      name: 'KPIs',
      rows: [
        { metric: 'Range', value: rangeLabel, extra: '' },
        { metric: 'Group', value: payload.groupId ?? 'All groups', extra: '' },
        { metric: 'Mentor', value: payload.mentorId ?? 'All mentors', extra: '' },
        { metric: 'Total students', value: kpis.totalStudents, extra: '' },
        { metric: 'Reportable days', value: kpis.daysInRange, extra: '' },
        { metric: 'Good', value: kpis.goodCount, extra: '' },
        { metric: 'Caution', value: kpis.cautionCount, extra: '' },
        { metric: 'Lagging', value: kpis.laggingCount, extra: '' },
        { metric: 'Pending', value: kpis.pendingCount, extra: '' },
      ],
    },
    { name: 'Students', rows: filtered.map(studentExportRow) },
  ];
}

export function studentReportTableRows(filtered: StudentReportRow[]) {
  return filtered.map(studentExportRow);
}

async function reportableYmdsInRange(from: string, to: string, courseId: string) {
  const all = await listReportableYmds(to, courseId);
  return all.filter((ymd) => ymd >= from && ymd <= to).sort();
}

function calendarYmdsDescending(from: string, to: string) {
  const days: string[] = [];
  let ymd = to;
  while (ymd >= from) {
    days.push(ymd);
    if (ymd === from) break;
    ymd = shiftYmd(ymd, -1);
  }
  return days;
}

export async function loadStudentPerformanceHistory(
  studentId: string,
): Promise<StudentPerformanceHistory> {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      fullName: true,
      email: true,
      courseId: true,
      createdAt: true,
      group: { select: { name: true } },
    },
  });
  if (!student) throw new AppError(404, 'Student not found');
  if (!student.courseId) throw new AppError(400, 'Student program is not configured');

  const today = istYmd();
  const programWindow = await loadProgramWindow(student.courseId);
  const range = overallAttendanceRange(programWindow, null, today);
  const reportable = await reportableYmdsInRange(range.from, range.to, student.courseId);
  if (reportable.length > 0) await ensureDailyScoresForDates(reportable, student.courseId);

  const dailyRows =
    reportable.length === 0
      ? []
      : await prisma.studentDailyPerformance.findMany({
          where: {
            studentId,
            date: {
              gte: istDateOnly(reportable[0]!),
              lt: istDateOnly(shiftYmd(reportable[reportable.length - 1]!, 1)),
            },
          },
        });

  const byYmd = new Map<string, DailyRow>();
  for (const row of dailyRows) {
    byYmd.set(row.date.toISOString().slice(0, 10), row);
  }

  const days = calendarYmdsDescending(range.from, range.to).map((ymd) =>
    mapDayRow(ymd, byYmd.get(ymd)),
  );

  return {
    studentId: student.id,
    name: displayName(student.fullName, student.email),
    email: student.email,
    groupName: student.group?.name ?? null,
    registeredAt: istDisplayDate(student.createdAt),
    from: range.from,
    to: range.to,
    displayFrom: istDisplayDate(ymdDayBounds(range.from).start),
    displayTo: istDisplayDate(ymdDayBounds(range.to).start),
    days,
  };
}

export async function loadStudentReport(
  query: StudentReportQuery,
  scope: ProgramScope | ProgramFilter,
): Promise<StudentReportPayload> {
  const { from, to, groupId, mentorId } = query;
  const registered = registeredScope(scope, groupId, mentorId);
  const instant = inclusiveInstantBounds(from, to);
  const asOfTo = { ...registered, createdAt: { lt: instant.end } };
  const ids = courseIdsFrom(scope);
  const courseFilter = ids.length === 1 ? ids[0]! : { in: ids };
  const ymdLists = await Promise.all(
    ids.map((courseId) => reportableYmdsInRange(from, to, courseId)),
  );
  const ymds = [...new Set(ymdLists.flat())].sort();
  await Promise.all(
    ids.map(async (courseId, index) => {
      const courseYmds = ymdLists[index] ?? [];
      if (courseYmds.length > 0) await ensureDailyScoresForDates(courseYmds, courseId);
    }),
  );

  const [students, mentors, dailyRows] = await Promise.all([
    prisma.student.findMany({
      where: asOfTo,
      include: { group: { include: { mentor: { select: { id: true, name: true } } } } },
      orderBy: { fullName: 'asc' },
    }),
    prisma.adminUser.findMany({
      where: {
        role: 'mentor',
        isActive: true,
        groupId: { not: null },
        group: { courseId: courseFilter },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    ymds.length === 0
      ? Promise.resolve([] as DailyRow[])
      : prisma.studentDailyPerformance.findMany({
          where: {
            date: {
              gte: istDateOnly(ymds[0]!),
              lt: istDateOnly(shiftYmd(ymds[ymds.length - 1]!, 1)),
            },
            student: asOfTo,
          },
        }),
  ]);

  const byStudent = new Map<string, DailyRow[]>();
  for (const row of dailyRows) {
    const list = byStudent.get(row.studentId) ?? [];
    list.push(row);
    byStudent.set(row.studentId, list);
  }

  const rows: StudentReportRow[] = students.map((student) => {
    const days = byStudent.get(student.id) ?? [];
    const agg = aggregateStudentDays(days);
    return {
      studentId: student.id,
      studentName: displayName(student.fullName, student.email),
      email: student.email,
      groupId: student.groupId,
      groupName: student.group?.name ?? null,
      mentorId: student.group?.mentor?.id ?? null,
      mentorName: student.group?.mentor?.name ?? null,
      registeredAt: istDisplayDate(student.createdAt),
      attendance: agg.attendance,
      reflection: agg.reflection,
      quiz: agg.quiz,
      quizMarks: agg.quizMarks,
      quizMax: agg.quizMax,
      activity: agg.activity,
      activityMarks: agg.activityMarks,
      activityMax: agg.activityMax,
      reflectionMarks: agg.reflectionMarks,
      reflectionMax: agg.reflectionMax,
      total: agg.total,
      status: agg.status,
    };
  });

  return {
    from,
    to,
    displayFrom: istDisplayDate(ymdDayBounds(from).start),
    displayTo: istDisplayDate(ymdDayBounds(to).start),
    groupId: groupId ?? null,
    mentorId: mentorId ?? null,
    kpis: {
      totalStudents: rows.length,
      daysInRange: ymds.length,
      goodCount: rows.filter((row) => row.status === 'good').length,
      cautionCount: rows.filter((row) => row.status === 'caution').length,
      laggingCount: rows.filter((row) => row.status === 'lagging').length,
      pendingCount: rows.filter((row) => row.status === 'pending').length,
    },
    students: rows,
    mentors,
  };
}
