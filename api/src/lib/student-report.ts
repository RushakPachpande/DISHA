import { prisma } from './prisma.js';
import { overallAsOfEndOfDay, overallBoardsAsOf } from './leaderboard.js';
import {
  activeScope,
  quizSnapshot,
  rangeAttendanceForStudents,
  registeredScope,
  reportEventWindow,
  inclusiveInstantBounds,
} from './dashboard-reports.js';
import { istDisplayDate, ymdDayBounds } from './ist-date.js';

export type RegistrationStatus = 'all' | 'new' | 'existing';
export type AttendanceFilter = 'all' | 'present' | 'absent';

export interface StudentReportRow {
  studentId: string;
  name: string;
  email: string;
  groupId: string | null;
  groupName: string | null;
  mentorId: string | null;
  mentorName: string | null;
  registeredAt: string;
  attendancePresent: number;
  attendanceSessions: number;
  attendancePct: number | null;
  periodQuizScore: number | null;
  overallScore: number;
  overallTotal: number;
  percentage: number | null;
  rank: number | null;
  presentInRange: boolean;
  isNewInRange: boolean;
}

export interface StudentReportKpis {
  totalStudents: number;
  newRegistrations: number;
  present: number | null;
  absent: number | null;
  attendancePct: number | null;
  quizParticipation: {
    value: number | null;
    completed: number | null;
    total: number;
  };
}

export interface StudentReportPayload {
  from: string;
  to: string;
  displayFrom: string;
  displayTo: string;
  groupId: string | null;
  mentorId: string | null;
  hasSessions: boolean;
  kpis: StudentReportKpis;
  students: StudentReportRow[];
  mentors: { id: string; name: string }[];
}

export interface StudentReportQuery {
  from: string;
  to: string;
  groupId?: string;
  mentorId?: string;
  registrationStatus?: RegistrationStatus;
  attendanceStatus?: AttendanceFilter;
  q?: string;
}

function displayName(fullName: string | null, email: string) {
  return fullName?.trim() || email;
}

function pct(present: number, sessions: number) {
  if (sessions <= 0) return null;
  return Math.round((present / sessions) * 1000) / 10;
}

export function parseRegistrationStatus(raw: unknown): RegistrationStatus | null {
  if (raw == null || raw === '' || raw === 'all') return 'all';
  const value = String(raw);
  if (value === 'new' || value === 'existing') return value;
  return null;
}

export function parseAttendanceFilter(raw: unknown): AttendanceFilter | null {
  if (raw == null || raw === '' || raw === 'all') return 'all';
  const value = String(raw);
  if (value === 'present' || value === 'absent') return value;
  return null;
}

export function filterStudentReportRows(
  rows: StudentReportRow[],
  opts: {
    registrationStatus?: RegistrationStatus;
    attendanceStatus?: AttendanceFilter;
    q?: string;
    hasSessions: boolean;
  },
) {
  const term = opts.q?.trim().toLowerCase() ?? '';
  const registration = opts.registrationStatus ?? 'all';
  const attendance = opts.hasSessions ? (opts.attendanceStatus ?? 'all') : 'all';
  return rows.filter((row) => {
    if (registration === 'new' && !row.isNewInRange) return false;
    if (registration === 'existing' && row.isNewInRange) return false;
    if (attendance === 'present' && !row.presentInRange) return false;
    if (attendance === 'absent' && row.presentInRange) return false;
    if (!term) return true;
    const hay = `${row.name} ${row.email} ${row.groupName ?? ''} ${row.mentorName ?? ''}`.toLowerCase();
    return hay.includes(term);
  });
}

function studentExportRow(row: StudentReportRow) {
  return {
    name: row.name,
    email: row.email,
    group: row.groupName ?? '',
    mentor: row.mentorName ?? '',
    registrationDate: row.registeredAt,
    attendancePct: row.attendancePct ?? '',
    quizScore: row.periodQuizScore ?? '',
    overallScore: row.overallScore,
    overallTotal: row.overallTotal,
    percentage: row.percentage ?? '',
    rank: row.rank ?? '',
  };
}

export function studentReportExportSheets(payload: StudentReportPayload, filtered: StudentReportRow[]) {
  const rangeLabel =
    payload.from === payload.to ? payload.displayFrom : `${payload.displayFrom} – ${payload.displayTo}`;
  const { kpis } = payload;
  return [
    {
      name: 'KPIs',
      rows: [
        { metric: 'Range', value: rangeLabel, extra: '' },
        { metric: 'Group', value: payload.groupId ?? 'All groups', extra: '' },
        { metric: 'Mentor', value: payload.mentorId ?? 'All mentors', extra: '' },
        { metric: 'Total students', value: kpis.totalStudents, extra: `Registered as of ${payload.displayTo}` },
        { metric: 'New registrations', value: kpis.newRegistrations, extra: '' },
        { metric: 'Present', value: kpis.present ?? '', extra: '' },
        { metric: 'Absent', value: kpis.absent ?? '', extra: '' },
        { metric: 'Attendance %', value: kpis.attendancePct ?? '', extra: '' },
        {
          metric: 'Quiz participation %',
          value: kpis.quizParticipation.value ?? '',
          extra:
            kpis.quizParticipation.completed == null
              ? ''
              : `${kpis.quizParticipation.completed} / ${kpis.quizParticipation.total}`,
        },
      ],
    },
    { name: 'Students', rows: filtered.map(studentExportRow) },
  ];
}

export function studentReportTableRows(filtered: StudentReportRow[]) {
  return filtered.map(studentExportRow);
}

export async function loadStudentReport(query: StudentReportQuery): Promise<StudentReportPayload> {
  const { from, to, groupId, mentorId } = query;
  const registered = registeredScope(groupId, mentorId);
  const instant = inclusiveInstantBounds(from, to);
  const events = reportEventWindow(from, to);
  const active = { ...activeScope(groupId, mentorId), createdAt: { lt: instant.end } };

  const [totalStudents, newRegistrations, boards, students, attempts, mentors] = await Promise.all([
    prisma.student.count({ where: { ...registered, createdAt: { lt: instant.end } } }),
    prisma.student.count({
      where: { ...registered, createdAt: { gte: instant.start, lt: instant.end } },
    }),
    overallBoardsAsOf(overallAsOfEndOfDay(to, groupId)),
    prisma.student.findMany({
      where: { ...registered, createdAt: { lt: instant.end } },
      include: { group: { include: { mentor: { select: { id: true, name: true } } } } },
      orderBy: { fullName: 'asc' },
    }),
    prisma.quizAttempt.findMany({
      where: {
        isAuthoritative: true,
        status: { in: ['submitted', 'auto_submitted'] },
        student: registered,
        quiz: {
          scheduledDate: { gte: events.eventStart, lt: events.eventEnd },
          status: { in: ['published', 'closed'] },
        },
      },
      select: { studentId: true, score: true },
    }),
    prisma.adminUser.findMany({
      where: { role: 'mentor', isActive: true, groupId: { not: null } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  const attendanceNow = await rangeAttendanceForStudents(
    from,
    to,
    students.map((s) => s.id),
  );
  const presentIds = new Set(attendanceNow.presentIds);
  const quizNow = await quizSnapshot(from, to, presentIds, active);
  const rankById = new Map(boards.individuals.map((row) => [row.studentId, row]));
  const quizByStudent = new Map<string, number>();
  for (const attempt of attempts) {
    quizByStudent.set(attempt.studentId, (quizByStudent.get(attempt.studentId) ?? 0) + attempt.score);
  }

  const rows: StudentReportRow[] = students.map((s) => {
    const board = rankById.get(s.id);
    const attendancePresent = attendanceNow.recordsByStudent.get(s.id) ?? 0;
    return {
      studentId: s.id,
      name: displayName(s.fullName, s.email),
      email: s.email,
      groupId: s.groupId,
      groupName: s.group?.name ?? null,
      mentorId: s.group?.mentor?.id ?? null,
      mentorName: s.group?.mentor?.name ?? null,
      registeredAt: istDisplayDate(s.createdAt),
      attendancePresent,
      attendanceSessions: attendanceNow.sessions,
      attendancePct: pct(attendancePresent, attendanceNow.sessions),
      periodQuizScore: quizByStudent.get(s.id) ?? null,
      overallScore: board?.score ?? 0,
      overallTotal: board?.total ?? 0,
      percentage: board?.percentage ?? null,
      rank: board?.rank ?? null,
      presentInRange: presentIds.has(s.id),
      isNewInRange: s.createdAt >= instant.start && s.createdAt < instant.end,
    };
  });

  return {
    from,
    to,
    displayFrom: istDisplayDate(ymdDayBounds(from).start),
    displayTo: istDisplayDate(ymdDayBounds(to).start),
    groupId: groupId ?? null,
    mentorId: mentorId ?? null,
    hasSessions: attendanceNow.sessions > 0,
    kpis: {
      totalStudents,
      newRegistrations,
      present: attendanceNow.present,
      absent: attendanceNow.absent,
      attendancePct: attendanceNow.pct,
      quizParticipation: {
        value: quizNow.participation,
        completed: quizNow.completed,
        total: presentIds.size,
      },
    },
    students: rows,
    mentors,
  };
}
