import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import {
  courseIdsFrom,
  inclusiveDbBounds,
  inclusiveInstantBounds,
  previousWindow,
  registeredScope,
  trendFrom,
  type MetricTrend,
} from './dashboard-reports.js';
import { istDisplayDate, istInstantBounds, istYmd, shiftYmd, ymdDayBounds } from './ist-date.js';
import {
  dayAttendanceMark,
  overallAttendanceRange,
  studentDayHistoryRows,
  studentOverallDayStats,
  type DayMark,
  type HistoryMark,
} from './attendance-report-math.js';
import { loadProgramWindow, loadUnionProgramWindow } from './settings.js';
import {
  type ProgramFilter,
  type ProgramScope,
  groupWhere,
  groupWhereFilter,
} from './program-scope.js';
import { realStudentWhere } from './real-student.js';
import { type AttendanceFilter } from './student-report.js';

function isProgramFilter(scope: ProgramScope | ProgramFilter): scope is ProgramFilter {
  return Array.isArray((scope as ProgramFilter).courseIds);
}

function groupsScope(scope: ProgramScope | ProgramFilter) {
  return isProgramFilter(scope) ? groupWhereFilter(scope) : groupWhere(scope);
}

export type { DayMark };

export interface AttendanceReportStudent {
  studentId: string;
  name: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  registeredAt: string;
  statusToday: 'present' | 'absent' | null;
  unmarkedOnTo: boolean;
  daysPresent: number;
  daysAbsent: number;
  attendancePct: number | null;
  last4: DayMark[];
}

export interface AttendanceReportGroup {
  rank: number;
  groupId: string;
  groupName: string;
  totalStudents: number;
  present: number | null;
  absent: number | null;
  attendancePct: number | null;
}

export interface AttendanceException {
  studentId: string;
  name: string;
  groupName: string | null;
  attendancePct?: number | null;
}

export interface AttendanceReportPayload {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  groupId: string | null;
  dayNumber: number | null;
  hasSessionsOnTo: boolean;
  kpis: {
    totalStudents: number;
    newRegistrations: number;
    present: MetricTrend;
    absent: MetricTrend;
    attendancePct: MetricTrend;
    yetToMark: number | null;
  };
  groups: AttendanceReportGroup[];
  absentToday: AttendanceException[];
  below75: AttendanceException[];
  students: AttendanceReportStudent[];
  last4Days: { ymd: string; label: string }[];
}

export interface AttendanceReportQuery {
  from: string;
  to: string;
  groupId?: string;
  attendanceStatus?: AttendanceFilter;
  q?: string;
}

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

function dayPct(present: number, roster: number) {
  if (roster <= 0) return null;
  return Math.round((present / roster) * 100);
}

function daysInclusive(from: string, to: string) {
  const start = ymdDayBounds(from).start.getTime();
  const end = ymdDayBounds(to).start.getTime();
  return Math.round((end - start) / 86_400_000) + 1;
}

function last4Ymds() {
  const today = istYmd();
  return [today, shiftYmd(today, -1), shiftYmd(today, -2), shiftYmd(today, -3)];
}

async function loadSessionsByDay(ymds: string[], courseId?: string | { in: string[] }) {
  const unique = [...new Set(ymds)].sort();
  const map = new Map<string, string[]>();
  for (const ymd of unique) map.set(ymd, []);
  if (unique.length === 0) return map;
  const start = ymdDayBounds(unique[0]!).start;
  const end = ymdDayBounds(unique[unique.length - 1]!).end;
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end }, ...(courseId ? { courseId } : {}) },
    select: { id: true, date: true },
  });
  for (const session of sessions) {
    const ymd = istYmd(session.date);
    map.get(ymd)?.push(session.id);
  }
  return map;
}

async function loadOverallDayMarks(
  from: string,
  to: string,
  studentIds: string[],
  courseId?: string | { in: string[] },
) {
  const { start, end } = inclusiveDbBounds(from, to);
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end }, ...(courseId ? { courseId } : {}) },
    select: { id: true, date: true },
  });
  const sessionYmds = [...new Set(sessions.map((s) => istYmd(s.date)))].sort();
  const presentByStudent = new Map<string, Set<string>>();
  if (sessions.length === 0 || studentIds.length === 0) {
    return { sessionYmds, presentByStudent };
  }
  const records = await prisma.attendanceRecord.findMany({
    where: {
      status: 'present',
      studentId: { in: studentIds },
      sessionId: { in: sessions.map((s) => s.id) },
    },
    select: { studentId: true, sessionId: true },
  });
  const ymdBySession = new Map(sessions.map((s) => [s.id, istYmd(s.date)]));
  for (const row of records) {
    const ymd = ymdBySession.get(row.sessionId);
    if (!ymd) continue;
    let set = presentByStudent.get(row.studentId);
    if (!set) {
      set = new Set();
      presentByStudent.set(row.studentId, set);
    }
    set.add(ymd);
  }
  return { sessionYmds, presentByStudent };
}

async function recordsForSessions(sessionIds: string[], studentIds: string[]) {
  if (sessionIds.length === 0 || studentIds.length === 0) {
    return [] as { studentId: string; sessionId: string; status: string }[];
  }
  return prisma.attendanceRecord.findMany({
    where: { sessionId: { in: sessionIds }, studentId: { in: studentIds } },
    select: { studentId: true, sessionId: true, status: true },
  });
}

function daySets(
  sessionIds: string[],
  records: { studentId: string; sessionId: string; status: string }[],
) {
  const ids = new Set(sessionIds);
  const presentIds = new Set<string>();
  const markedIds = new Set<string>();
  for (const row of records) {
    if (!ids.has(row.sessionId)) continue;
    markedIds.add(row.studentId);
    if (row.status === 'present') presentIds.add(row.studentId);
  }
  return { presentIds, markedIds, hasSessions: sessionIds.length > 0 };
}

function dayMark(
  ymd: string,
  studentId: string,
  sessionsByDay: Map<string, string[]>,
  presentByDay: Map<string, Set<string>>,
  registeredYmd: string,
): DayMark {
  return dayAttendanceMark(
    ymd,
    registeredYmd,
    (sessionsByDay.get(ymd) ?? []).length > 0,
    presentByDay.get(ymd)?.has(studentId) ?? false,
  );
}

function rankGroups(rows: Omit<AttendanceReportGroup, 'rank'>[]): AttendanceReportGroup[] {
  const sorted = [...rows].sort((a, b) => {
    if (a.attendancePct == null && b.attendancePct == null)
      return a.groupName.localeCompare(b.groupName);
    if (a.attendancePct == null) return 1;
    if (b.attendancePct == null) return -1;
    if (b.attendancePct !== a.attendancePct) return b.attendancePct - a.attendancePct;
    return a.groupName.localeCompare(b.groupName);
  });
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

export function filterAttendanceReportRows(
  rows: AttendanceReportStudent[],
  opts: { attendanceStatus?: AttendanceFilter; q?: string; hasSessionsOnTo: boolean },
) {
  const term = opts.q?.trim().toLowerCase() ?? '';
  const attendance = opts.hasSessionsOnTo ? (opts.attendanceStatus ?? 'all') : 'all';
  return rows.filter((row) => {
    if (attendance === 'present' && row.statusToday !== 'present') return false;
    if (attendance === 'absent' && row.statusToday !== 'absent') return false;
    if (!term) return true;
    return `${row.name} ${row.email} ${row.groupName ?? ''}`.toLowerCase().includes(term);
  });
}

function studentExportRow(
  row: AttendanceReportStudent,
  last4Days: { ymd: string; label: string }[],
) {
  const last4: Record<string, string> = {};
  last4Days.forEach((day, index) => {
    const mark = row.last4[index];
    last4[`last4 ${day.label}`] = mark === 'NR' ? 'Not registered' : (mark ?? '');
  });
  return {
    name: row.name,
    email: row.email,
    group: row.groupName ?? '',
    registrationDate: row.registeredAt,
    statusToday: row.statusToday ?? '',
    attendancePct: row.attendancePct ?? '',
    daysPresent: row.daysPresent + row.daysAbsent > 0 ? row.daysPresent : '',
    daysAbsent: row.daysPresent + row.daysAbsent > 0 ? row.daysAbsent : '',
    ...last4,
  };
}

export function attendanceReportExportSheets(
  payload: AttendanceReportPayload,
  filtered: AttendanceReportStudent[],
): { name: string; rows: Record<string, unknown>[] }[] {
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
        {
          metric: 'As of',
          value: payload.displayTo,
          extra: payload.dayNumber ? `Day ${payload.dayNumber}` : '',
        },
        {
          metric: 'Total students',
          value: kpis.totalStudents,
          extra: `Registered as of ${payload.displayTo}`,
        },
        { metric: 'New registrations', value: kpis.newRegistrations, extra: payload.displayTo },
        { metric: 'Present today', value: kpis.present.value ?? '', extra: '' },
        { metric: 'Absent today', value: kpis.absent.value ?? '', extra: '' },
        { metric: 'Attendance %', value: kpis.attendancePct.value ?? '', extra: '' },
        { metric: 'Yet to mark', value: kpis.yetToMark ?? '', extra: '' },
      ],
    },
    {
      name: 'Groups',
      rows: payload.groups.map((g) => ({
        rank: g.rank,
        group: g.groupName,
        totalStudents: g.totalStudents,
        present: g.present ?? '',
        absent: g.absent ?? '',
        attendancePct: g.attendancePct ?? '',
      })),
    },
    {
      name: 'Absent today',
      rows: payload.absentToday.map((row) => ({ name: row.name, group: row.groupName ?? '' })),
    },
    {
      name: 'Below 75',
      rows: payload.below75.map((row) => ({
        name: row.name,
        group: row.groupName ?? '',
        attendancePct: row.attendancePct ?? '',
      })),
    },
    { name: 'Students', rows: filtered.map((row) => studentExportRow(row, payload.last4Days)) },
  ];
}

export function attendanceReportTableRows(
  filtered: AttendanceReportStudent[],
  last4Days: { ymd: string; label: string }[],
) {
  return filtered.map((row) => studentExportRow(row, last4Days));
}

export async function loadAttendanceReport(
  query: AttendanceReportQuery,
  scope: ProgramScope | ProgramFilter,
): Promise<AttendanceReportPayload> {
  const { from, to, groupId } = query;
  const registered = registeredScope(scope, groupId);
  const instant = inclusiveInstantBounds(from, to);
  const toDay = istInstantBounds(to);
  const prev = previousWindow(from, to);
  const last4 = last4Ymds();
  const today = istYmd();
  const ids = courseIdsFrom(scope);
  const courseFilter = ids.length === 1 ? ids[0]! : { in: ids };

  const [students, groups, firstSession, newRegistrations, programWindow] = await Promise.all([
    prisma.student.findMany({
      where: { ...registered, createdAt: { lt: instant.end } },
      include: { group: { select: { id: true, name: true } } },
      orderBy: { fullName: 'asc' },
    }),
    prisma.group.findMany({
      where: { ...groupsScope(scope), active: true, ...(groupId ? { id: groupId } : {}) },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.attendanceSession.findFirst({
      where: { courseId: courseFilter },
      orderBy: { date: 'asc' },
      select: { date: true },
    }),
    prisma.student.count({
      where: { ...registered, createdAt: { gte: toDay.start, lt: toDay.end } },
    }),
    loadUnionProgramWindow(ids),
  ]);

  const studentIds = students.map((s) => s.id);
  const firstSessionYmd = firstSession ? istYmd(firstSession.date) : null;
  const dayNumber = firstSessionYmd ? daysInclusive(firstSessionYmd, to) : null;
  const overallRange = overallAttendanceRange(programWindow, firstSessionYmd, today);
  const sessionsByDay = await loadSessionsByDay([to, prev.to, ...last4], courseFilter);
  const sessionIds = [...sessionsByDay.values()].flat();
  const [records, overallDays] = await Promise.all([
    recordsForSessions(sessionIds, studentIds),
    loadOverallDayMarks(overallRange.from, overallRange.to, studentIds, courseFilter),
  ]);

  const toDaySets = daySets(sessionsByDay.get(to) ?? [], records);
  const prevDaySets = daySets(sessionsByDay.get(prev.to) ?? [], records);
  const presentByDay = new Map<string, Set<string>>();
  for (const [ymd, ids] of sessionsByDay) {
    presentByDay.set(ymd, daySets(ids, records).presentIds);
  }

  const totalStudents = students.length;
  const presentCount = toDaySets.hasSessions ? toDaySets.presentIds.size : null;
  const absentCount = toDaySets.hasSessions
    ? Math.max(0, totalStudents - toDaySets.presentIds.size)
    : null;
  const yetToMark = toDaySets.hasSessions
    ? students.filter((s) => !toDaySets.markedIds.has(s.id)).length
    : null;
  const prevPresent = prevDaySets.hasSessions ? prevDaySets.presentIds.size : null;
  const prevRoster = students.filter(
    (s) => s.createdAt < inclusiveInstantBounds(prev.from, prev.to).end,
  ).length;
  const prevAbsent = prevDaySets.hasSessions
    ? Math.max(0, prevRoster - prevDaySets.presentIds.size)
    : null;
  const nowPct = presentCount == null ? null : dayPct(presentCount, totalStudents);
  const prevPct = prevDaySets.hasSessions ? dayPct(prevPresent ?? 0, prevRoster) : null;

  const rows: AttendanceReportStudent[] = students.map((s) => {
    const presentToday = toDaySets.presentIds.has(s.id);
    const overall = studentOverallDayStats(
      overallDays.sessionYmds,
      overallDays.presentByStudent.get(s.id) ?? new Set(),
      istYmd(s.createdAt),
    );
    return {
      studentId: s.id,
      name: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      registeredAt: istDisplayDate(s.createdAt),
      statusToday: toDaySets.hasSessions ? (presentToday ? 'present' : 'absent') : null,
      unmarkedOnTo: toDaySets.hasSessions && !toDaySets.markedIds.has(s.id),
      daysPresent: overall.daysPresent,
      daysAbsent: overall.daysAbsent,
      attendancePct: overall.attendancePct,
      last4: last4.map((ymd) =>
        dayMark(ymd, s.id, sessionsByDay, presentByDay, istYmd(s.createdAt)),
      ),
    };
  });

  const groupRows = rankGroups(
    groups.map((group) => {
      const members = rows.filter((row) => row.groupId === group.id);
      const present = toDaySets.hasSessions
        ? members.filter((row) => row.statusToday === 'present').length
        : null;
      const roster = members.length;
      return {
        groupId: group.id,
        groupName: group.name,
        totalStudents: roster,
        present,
        absent: present == null ? null : Math.max(0, roster - present),
        attendancePct: present == null ? null : dayPct(present, roster),
      };
    }),
  );

  const last4Days = last4.map((ymd) => ({ ymd, label: istDisplayDate(ymdDayBounds(ymd).start) }));

  return {
    from,
    to,
    displayFrom: istDisplayDate(ymdDayBounds(from).start),
    displayTo: istDisplayDate(ymdDayBounds(to).start),
    groupId: groupId ?? null,
    dayNumber,
    hasSessionsOnTo: toDaySets.hasSessions,
    kpis: {
      totalStudents,
      newRegistrations,
      present: trendFrom(presentCount, prevPresent),
      absent: trendFrom(absentCount, prevAbsent),
      attendancePct: trendFrom(nowPct, prevPct),
      yetToMark,
    },
    groups: groupRows,
    absentToday: toDaySets.hasSessions
      ? rows
          .filter((row) => row.statusToday === 'absent')
          .map((row) => ({ studentId: row.studentId, name: row.name, groupName: row.groupName }))
      : [],
    below75: rows
      .filter((row) => row.attendancePct != null && row.attendancePct < 75)
      .sort((a, b) => (a.attendancePct ?? 0) - (b.attendancePct ?? 0))
      .map((row) => ({
        studentId: row.studentId,
        name: row.name,
        groupName: row.groupName,
        attendancePct: row.attendancePct,
      })),
    students: rows,
    last4Days,
  };
}

export interface AttendanceStudentHistoryDay {
  ymd: string;
  label: string;
  weekday: string;
  relative: 'Today' | 'Yesterday' | null;
  isSunday: boolean;
  hasSession: boolean;
  mark: HistoryMark;
}

export interface AttendanceStudentHistory {
  studentId: string;
  name: string;
  groupName: string | null;
  registeredAt: string;
  days: AttendanceStudentHistoryDay[];
}

export async function loadAttendanceStudentHistory(
  studentId: string,
): Promise<AttendanceStudentHistory> {
  const student = await prisma.student.findFirst({
    where: { id: studentId, ...realStudentWhere },
    include: { group: { select: { name: true } } },
  });
  if (!student) throw new AppError(404, 'Student not found');
  if (!student.courseId) throw new AppError(400, 'Student program is not configured');

  const today = istYmd();
  const [firstSession, programWindow] = await Promise.all([
    prisma.attendanceSession.findFirst({
      where: { courseId: student.courseId },
      orderBy: { date: 'asc' },
      select: { date: true },
    }),
    loadProgramWindow(student.courseId),
  ]);
  const firstSessionYmd = firstSession ? istYmd(firstSession.date) : null;
  const range = overallAttendanceRange(programWindow, firstSessionYmd, today);
  const overall = await loadOverallDayMarks(range.from, range.to, [student.id], student.courseId);
  const days = studentDayHistoryRows({
    from: range.from,
    to: range.to,
    today,
    registeredYmd: istYmd(student.createdAt),
    sessionYmds: new Set(overall.sessionYmds),
    presentYmds: overall.presentByStudent.get(student.id) ?? new Set(),
  }).map((row) => ({
    ...row,
    label: istDisplayDate(ymdDayBounds(row.ymd).start),
  }));

  return {
    studentId: student.id,
    name: displayName(student.fullName, student.email),
    groupName: student.group?.name ?? null,
    registeredAt: istDisplayDate(student.createdAt),
    days,
  };
}
