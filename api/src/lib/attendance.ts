import crypto from 'crypto';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { getSettings } from './settings.js';
import { haversineMeters } from './geo.js';
import { hashToken } from './auth-sessions.js';
import {
  combineIstDateTime,
  istDateOnly,
  istDayBounds,
  istDateTime,
  istDisplayDate,
  istHm,
  istInstantBounds,
  istYmd,
} from './ist-date.js';
import { resolveStudentAppUrl } from './app-url.js';
import { realPresentAttendanceWhere, realStudentWhere } from './real-student.js';
import {
  emitAttendanceMarked,
  emitAttendanceQrRotated,
  emitAttendanceSessionChanged,
} from '../socket/emitter.js';

export type AdminSessionStatus = 'inactive' | 'active' | 'closed';
export type StudentAttendanceStatus = 'unavailable' | 'upcoming' | 'pending' | 'present' | 'closed';

/** Non-ghost course students registered on or before the session's IST calendar day. */
export function courseRosterAsOfSessionDate(courseId: string, sessionDate: Date) {
  const { end } = istInstantBounds(istYmd(sessionDate));
  return {
    ...realStudentWhere,
    courseId,
    createdAt: { lt: end },
  };
}

export function newAttendanceToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function combineDateTime(dateYmd: string, hm: string): Date {
  return combineIstDateTime(dateYmd, hm);
}

export function assertSessionWindow(scheduledDate: string, startsAt: Date, endsAt: Date) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new AppError(400, 'Enter valid starts at and ends at times');
  }
  if (startsAt >= endsAt) {
    throw new AppError(400, 'Ends at must be after starts at');
  }
  if (istYmd(startsAt) !== scheduledDate || istYmd(endsAt) !== scheduledDate) {
    throw new AppError(400, 'Starts at and ends at must fall on the scheduled date');
  }
}

export function sessionTimesFromInput(input: {
  scheduledDate: string;
  startTime: string;
  endTime: string;
}) {
  const startsAt = combineDateTime(input.scheduledDate, input.startTime);
  const endsAt = combineDateTime(input.scheduledDate, input.endTime);
  assertSessionWindow(input.scheduledDate, startsAt, endsAt);
  return { date: istDateOnly(input.scheduledDate), startsAt, endsAt };
}

export function formatSessionHm(value: Date) {
  return istHm(value);
}

export const ATTENDANCE_QR_VERSION = 'DISHA1';

export function encodeAttendanceQrPayload(
  session: { name: string; date: Date; startsAt: Date; endsAt: Date; courseId: string | null },
  token: string,
) {
  if (!session.courseId) {
    throw new AppError(500, 'Attendance session is missing course binding');
  }
  return [
    ATTENDANCE_QR_VERSION,
    session.courseId,
    istYmd(session.date),
    formatSessionHm(session.startsAt),
    formatSessionHm(session.endsAt),
    token,
    session.name,
  ].join('|');
}

export function assertQrPayloadMatchesSession(
  session: { name: string; date: Date; startsAt: Date; endsAt: Date },
  payload: { name: string; scheduledDate: string; startTime: string; endTime: string },
) {
  const sameName = session.name.trim() === payload.name.trim();
  const sameDate = istYmd(session.date) === payload.scheduledDate;
  const sameStart = formatSessionHm(session.startsAt) === payload.startTime;
  const sameEnd = formatSessionHm(session.endsAt) === payload.endTime;
  if (sameName && sameDate && sameStart && sameEnd) return;
  throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
}

export function sessionIsToday(date: Date, now = new Date()) {
  const { start, end } = istDayBounds(now);
  return date >= start && date < end;
}

export function sessionIsLive(
  session: { active: boolean; startsAt: Date; endsAt: Date },
  now = new Date(),
) {
  return session.active && now >= session.startsAt && now <= session.endsAt;
}

export function assertSessionIsToday(date: Date, action: 'marked' | 'activated') {
  if (sessionIsToday(date)) return;
  const message =
    action === 'activated'
      ? "Only today's attendance session can be activated."
      : "Attendance can only be marked for today's session.";
  throw new AppError(400, message, 'NOT_TODAY');
}

export const MAX_LIVE_QR_TOKENS = 50;

const liveSessionInclude = {
  _count: { select: { records: { where: realPresentAttendanceWhere } } },
} as const;

export async function findSessionByQrToken(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const issued = await prisma.attendanceQrToken.findUnique({
    where: { tokenHash },
    select: { session: true },
  });
  if (issued) return issued.session;
  return prisma.attendanceSession.findUnique({ where: { qrTokenHash: tokenHash } });
}

async function loadAdminAttendanceSession(sessionId: string) {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: liveSessionInclude,
  });
  if (!session) throw new AppError(404, 'Session not found');
  return session;
}

export async function makeSoleActiveSession(sessionId: string, courseId: string) {
  await prisma.attendanceSession.updateMany({
    where: { id: { not: sessionId }, active: true, courseId },
    data: { active: false },
  });
  await prisma.attendanceQrToken.deleteMany({ where: { session: { active: false, courseId } } });
}

async function assertQrTokenCapacity(sessionId: string) {
  const liveCount = await prisma.attendanceQrToken.count({ where: { sessionId } });
  if (liveCount < MAX_LIVE_QR_TOKENS) return;
  throw new AppError(
    400,
    'Too many live QR codes for this session. Rotate all QRs or deactivate first.',
    'QR_TOKEN_LIMIT',
  );
}

async function replaceSessionQrToken(session: { id: string; endsAt: Date }, adminId: string) {
  await prisma.attendanceQrToken.deleteMany({ where: { sessionId: session.id } });
  const token = newAttendanceToken();
  const tokenHash = hashToken(token);
  const updated = await prisma.attendanceSession.update({
    where: { id: session.id },
    data: {
      active: true,
      qrTokenHash: tokenHash,
      qrExpiresAt: session.endsAt,
      qrGeneration: { increment: 1 },
    },
    include: liveSessionInclude,
  });
  await prisma.attendanceQrToken.create({
    data: { sessionId: session.id, tokenHash, issuedByAdminId: adminId },
  });
  emitAttendanceSessionChanged({
    sessionId: updated.id,
    active: updated.active,
    courseId: updated.courseId,
  });
  emitAttendanceQrRotated({
    sessionId: updated.id,
    qrGeneration: updated.qrGeneration,
    courseId: updated.courseId,
  });
  return { session: updated, token };
}

async function addSessionQrToken(session: { id: string; endsAt: Date }, adminId: string) {
  await assertQrTokenCapacity(session.id);
  const token = newAttendanceToken();
  await prisma.attendanceQrToken.create({
    data: { sessionId: session.id, tokenHash: hashToken(token), issuedByAdminId: adminId },
  });
  const updated = await prisma.attendanceSession.update({
    where: { id: session.id },
    data: { active: true, qrExpiresAt: session.endsAt },
    include: liveSessionInclude,
  });
  emitAttendanceSessionChanged({
    sessionId: updated.id,
    active: updated.active,
    courseId: updated.courseId,
  });
  return { session: updated, token };
}

export async function issueAttendanceQrDisplay(input: {
  sessionId: string;
  adminId: string;
  rotate: boolean;
}) {
  const session = await loadAdminAttendanceSession(input.sessionId);
  assertSessionIsToday(session.date, 'activated');
  if (!session.courseId) throw new AppError(400, 'Session is missing course binding');
  if (session.markMode === 'check_in') {
    throw new AppError(
      400,
      'This session uses location check-in. Activate check-in instead of a QR.',
      'CHECK_IN_MODE',
    );
  }
  await makeSoleActiveSession(session.id, session.courseId);
  if (input.rotate || !session.active) return replaceSessionQrToken(session, input.adminId);
  return addSessionQrToken(session, input.adminId);
}

export async function activateCheckInSession(sessionId: string) {
  const session = await loadAdminAttendanceSession(sessionId);
  assertSessionIsToday(session.date, 'activated');
  if (!session.courseId) throw new AppError(400, 'Session is missing course binding');
  if (session.markMode !== 'check_in') {
    throw new AppError(400, 'This session uses QR attendance. Activate a QR instead.', 'QR_MODE');
  }
  const settings = await getSettings(session.courseId);
  if (!settings.attendanceLocationEnabled) {
    throw new AppError(
      400,
      'Enable campus geofence in Settings before activating a location check-in session.',
      'GEOFENCE_REQUIRED',
    );
  }
  await makeSoleActiveSession(session.id, session.courseId);
  await prisma.attendanceQrToken.deleteMany({ where: { sessionId: session.id } });
  const updated = await prisma.attendanceSession.update({
    where: { id: session.id },
    data: { active: true, qrExpiresAt: session.endsAt },
    include: liveSessionInclude,
  });
  emitAttendanceSessionChanged({
    sessionId: updated.id,
    active: updated.active,
    courseId: updated.courseId,
  });
  return updated;
}

export async function applySessionMarkModeChange(
  sessionId: string,
  previousMode: 'qr' | 'check_in',
  nextMode: 'qr' | 'check_in',
) {
  if (previousMode === nextMode) return;
  await prisma.attendanceQrToken.deleteMany({ where: { sessionId } });
  if (nextMode === 'check_in') {
    // Stay active if still in today's window; students use check-in without QR tokens.
    return;
  }
  // Switching to QR requires a fresh Activate QR to issue tokens.
  await prisma.attendanceSession.update({
    where: { id: sessionId },
    data: { active: false },
  });
}

export async function deactivateAttendanceSession(sessionId: string) {
  await prisma.attendanceQrToken.deleteMany({ where: { sessionId } });
  const updated = await prisma.attendanceSession.update({
    where: { id: sessionId },
    data: { active: false },
    include: liveSessionInclude,
  });
  emitAttendanceSessionChanged({
    sessionId: updated.id,
    active: updated.active,
    courseId: updated.courseId,
  });
  return updated;
}

export function pickLiveOrLatestSession<
  T extends { active: boolean; startsAt: Date; endsAt: Date },
>(sessions: T[], now = new Date()) {
  return sessions.find((s) => sessionIsLive(s, now)) ?? sessions[sessions.length - 1] ?? null;
}

export function sessionStatus(session: {
  active: boolean;
  startsAt: Date;
  endsAt: Date;
}): AdminSessionStatus {
  const now = new Date();
  if (!session.active) return 'inactive';
  if (now > session.endsAt) return 'closed';
  return 'active';
}

export function serializeAdminSession<
  T extends {
    id: string;
    name: string;
    date: Date;
    startsAt: Date;
    endsAt: Date;
    active: boolean;
    markMode?: 'qr' | 'check_in';
    qrGeneration?: number;
    _count?: { records: number };
  },
>(session: T, presentCount?: number) {
  return {
    id: session.id,
    name: session.name,
    date: istYmd(session.date),
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    startTime: formatSessionHm(session.startsAt),
    endTime: formatSessionHm(session.endsAt),
    markMode: session.markMode ?? 'qr',
    active: session.active,
    qrGeneration: session.qrGeneration ?? 0,
    presentCount: presentCount ?? session._count?.records ?? 0,
    status: sessionStatus(session),
  };
}

export function studentDisplayName(student: {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
}) {
  const full = student.fullName?.trim();
  if (full) return full;
  const composed = [student.firstName, student.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return composed || student.email;
}

const studentRosterSelect = {
  id: true,
  fullName: true,
  firstName: true,
  lastName: true,
  email: true,
  group: { select: { name: true, code: true } },
  college: { select: { name: true } },
} as const;

export function serializeAttendanceMark(record: {
  id: string;
  scannedAt: Date;
  status?: 'present' | 'absent';
  source?: 'qr' | 'admin' | 'check_in';
  markedByAdmin?: { name: string } | null;
  student: {
    id: string;
    fullName: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string;
    group?: { name: string; code: string } | null;
    college?: { name: string } | null;
  };
}) {
  return {
    id: record.id,
    studentId: record.student.id,
    scannedAt: record.scannedAt,
    studentName: studentDisplayName(record.student),
    groupName: record.student.group?.name ?? '',
    groupCode: record.student.group?.code ?? '',
    collegeName: record.student.college?.name ?? '',
    status: record.status ?? 'present',
    source: record.source ?? 'qr',
    markedByAdminName: record.markedByAdmin?.name ?? null,
  };
}

function compareStudentName(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

export async function attendanceAdminStatus(sessionId: string, opts?: { roster?: boolean }) {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
  });
  if (!session) throw new AppError(404, 'Session not found');
  if (!session.courseId) throw new AppError(400, 'Session is missing course binding');

  const courseStudentWhere = courseRosterAsOfSessionDate(session.courseId, session.date);
  const presentWhere = {
    sessionId: session.id,
    status: 'present' as const,
    student: courseStudentWhere,
  };

  const [registeredCount, presentCount, records] = await Promise.all([
    prisma.student.count({ where: courseStudentWhere }),
    prisma.attendanceRecord.count({ where: presentWhere }),
    prisma.attendanceRecord.findMany({
      where: presentWhere,
      orderBy: { scannedAt: 'desc' },
      select: {
        id: true,
        scannedAt: true,
        status: true,
        source: true,
        markedByAdmin: { select: { name: true } },
        student: { select: studentRosterSelect },
      },
    }),
  ]);

  const absentStudents = opts?.roster
    ? await loadAbsentStudents(
        session.id,
        courseStudentWhere,
        records.map((record) => record.student.id),
      )
    : [];

  return {
    session: {
      ...serializeAdminSession(session, presentCount),
      registeredCount,
      absentCount: Math.max(0, registeredCount - presentCount),
    },
    recentMarks: records.map(serializeAttendanceMark),
    absentStudents,
  };
}

async function loadAbsentStudents(
  sessionId: string,
  courseStudentWhere: ReturnType<typeof courseRosterAsOfSessionDate>,
  presentIds: string[],
) {
  const present = new Set(presentIds);
  const [students, absentRecords] = await Promise.all([
    prisma.student.findMany({
      where: courseStudentWhere,
      select: studentRosterSelect,
    }),
    prisma.attendanceRecord.findMany({
      where: { sessionId, status: 'absent', student: courseStudentWhere },
      select: {
        studentId: true,
        scannedAt: true,
        source: true,
        markedByAdmin: { select: { name: true } },
      },
    }),
  ]);
  const absentByStudent = new Map(absentRecords.map((record) => [record.studentId, record]));
  return students
    .filter((student) => !present.has(student.id))
    .map((student) => {
      const record = absentByStudent.get(student.id);
      return {
        id: student.id,
        studentName: studentDisplayName(student),
        groupName: student.group?.name ?? '',
        groupCode: student.group?.code ?? '',
        collegeName: student.college?.name ?? '',
        source: record?.source ?? null,
        scannedAt: record?.scannedAt ?? null,
        markedByAdminName: record?.markedByAdmin?.name ?? null,
      };
    })
    .sort((a, b) => compareStudentName(a.studentName, b.studentName));
}

function unavailableContext() {
  return {
    status: 'unavailable' as const satisfies StudentAttendanceStatus,
    canScan: false,
    message: 'No attendance session today.',
    markMode: null as 'qr' | 'check_in' | null,
    session: null,
    record: null,
  };
}

function pickTodayStudentSession<T extends { active: boolean; startsAt: Date; endsAt: Date }>(
  sessions: T[],
  now: Date,
) {
  const live = sessions.find((s) => sessionIsLive(s, now));
  if (live) return live;
  const upcoming = sessions.find((s) => now < s.startsAt);
  return upcoming ?? sessions[sessions.length - 1] ?? null;
}

function contextStatusForSession(
  session: { active: boolean; startsAt: Date; endsAt: Date; markMode?: 'qr' | 'check_in' },
  record: { status: 'present' | 'absent'; source: 'qr' | 'admin' | 'check_in' } | null,
  now: Date,
) {
  const checkIn = session.markMode === 'check_in';
  if (record?.status === 'present') {
    return {
      status: 'present' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'Your attendance has already been recorded for this session.',
    };
  }
  if (record?.source === 'admin') {
    return {
      status: 'closed' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'An administrator has set your attendance for this session.',
    };
  }
  if (now < session.startsAt) {
    return {
      status: 'upcoming' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'Attendance has not opened yet.',
    };
  }
  if (!sessionIsLive(session, now)) {
    return {
      status: 'closed' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'Attendance for this session is currently closed.',
    };
  }
  return {
    status: 'pending' as const satisfies StudentAttendanceStatus,
    canScan: true,
    message: checkIn
      ? 'Check in at the venue to mark attendance.'
      : 'Scan the QR displayed by ASM to mark attendance.',
  };
}

export async function studentAttendanceHistory(studentId: string) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { courseId: true },
  });
  if (!student?.courseId) {
    return { sessions: [] };
  }

  const now = new Date();
  const sessions = await prisma.attendanceSession.findMany({
    where: { courseId: student.courseId, startsAt: { lte: now } },
    include: {
      records: {
        where: { studentId },
        select: { scannedAt: true, status: true, source: true },
        take: 1,
      },
    },
    orderBy: [{ date: 'desc' }, { startsAt: 'desc' }],
  });
  return {
    sessions: sessions.map((session) => {
      const record = session.records[0] ?? null;
      return {
        id: session.id,
        name: session.name,
        date: istYmd(session.date),
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        present: record?.status === 'present',
        source: record?.source ?? null,
        scannedAt: record?.status === 'present' ? record.scannedAt : null,
      };
    }),
  };
}

export function sessionExportFilename(session: { date: Date; name: string }) {
  const slug =
    session.name
      .trim()
      .replace(/[^\w]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'session';
  return `attendance-${istYmd(session.date)}-${slug}`;
}

export async function sessionAttendanceExport(sessionId: string) {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: { _count: { select: { records: { where: realPresentAttendanceWhere } } } },
  });
  if (!session) throw new AppError(404, 'Session not found');
  if (!session.courseId) throw new AppError(400, 'Session is missing course binding');
  if (session.active) {
    throw new AppError(409, 'Deactivate the session before exporting', 'SESSION_ACTIVE');
  }

  const students = await prisma.student.findMany({
    where: courseRosterAsOfSessionDate(session.courseId, session.date),
    include: {
      attendanceRecords: { where: { sessionId: session.id } },
      group: true,
      college: true,
    },
    orderBy: { fullName: 'asc' },
  });
  const sessionLabel = `${istDisplayDate(session.date)} - ${session.name}`;
  const rows = students.map((student) => {
    const record = student.attendanceRecords[0];
    const present = record?.status === 'present';
    return {
      name: student.fullName ?? '',
      email: student.email,
      group: student.group?.name ?? '',
      college: student.college?.name ?? '',
      session: sessionLabel,
      status: present ? 'Present' : 'Absent',
      source: present
        ? record?.source === 'admin'
          ? 'Admin'
          : record?.source === 'check_in'
            ? 'Check-in'
            : 'QR'
        : record?.source === 'admin'
          ? 'Admin'
          : '',
      markedAt: present && record ? istDateTime(record.scannedAt) : '',
    };
  });
  return { rows, filename: sessionExportFilename(session) };
}

export async function studentAttendanceContext(studentId: string) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { courseId: true },
  });
  if (!student?.courseId) return unavailableContext();

  const { start, end } = istDayBounds();
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end }, courseId: student.courseId },
    include: { records: { where: { studentId } } },
    orderBy: { startsAt: 'asc' },
  });
  const now = new Date();
  const session = pickTodayStudentSession(sessions, now);
  if (!session) return unavailableContext();

  const record = session.records[0] ?? null;
  const { status, canScan, message } = contextStatusForSession(
    session,
    record ? { status: record.status, source: record.source } : null,
    now,
  );
  return {
    status,
    canScan,
    message,
    markMode: session.markMode ?? 'qr',
    session: {
      id: session.id,
      name: session.name,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      active: session.active,
      markMode: session.markMode ?? 'qr',
    },
    record,
  };
}

export async function validateAndMark(
  studentId: string,
  input: {
    token: string;
    name: string;
    scheduledDate: string;
    startTime: string;
    endTime: string;
    latitude: number;
    longitude: number;
    accuracy?: number;
  },
) {
  const { token, latitude, longitude, accuracy } = input;
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      courseId: true,
      fullName: true,
      firstName: true,
      lastName: true,
      email: true,
    },
  });
  if (!student?.courseId) {
    throw new AppError(400, 'Student program is not configured');
  }
  const settings = await getSettings(student.courseId);
  const session = await findSessionByQrToken(token);
  if (!session) throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
  if (!session.courseId) {
    throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
  }
  if (session.courseId !== student.courseId) {
    throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
  }
  if (session.markMode !== 'qr') {
    throw new AppError(
      400,
      'This session uses location check-in. Open Attendance and tap Check in.',
      'CHECK_IN_REQUIRED',
    );
  }
  assertQrPayloadMatchesSession(session, input);

  assertSessionIsToday(session.date, 'marked');
  const now = new Date();
  if (!session.active) {
    throw new AppError(400, 'Attendance for this session is currently closed.', 'INACTIVE');
  }
  if (now < session.startsAt || now > session.endsAt || now > session.qrExpiresAt) {
    throw new AppError(
      400,
      'Attendance is only accepted during the scheduled session window.',
      'WINDOW_CLOSED',
      { startsAt: session.startsAt, endsAt: session.endsAt },
    );
  }

  const existing = await prisma.attendanceRecord.findUnique({
    where: { studentId_sessionId: { studentId, sessionId: session.id } },
  });
  if (existing) {
    if (existing.source === 'admin') {
      throw new AppError(
        403,
        'An administrator has set your attendance for this session.',
        'ATTENDANCE_LOCKED_BY_ADMIN',
      );
    }
    throw new AppError(409, 'Your attendance has already been recorded.', 'DUPLICATE_ATTENDANCE');
  }

  let distanceMeters = 0;
  if (settings.attendanceLocationEnabled) {
    distanceMeters = haversineMeters(
      settings.campusLatitude,
      settings.campusLongitude,
      latitude,
      longitude,
    );
    if (distanceMeters > settings.geofenceRadiusMeters) {
      throw new AppError(
        400,
        `You are outside the allowed campus area (${Math.round(distanceMeters)} m). Move closer and try again.`,
        'OUTSIDE_GEOFENCE',
        { distanceMeters: Math.round(distanceMeters), radiusMeters: settings.geofenceRadiusMeters },
      );
    }
  }

  const scannedAt = new Date();
  const record = await prisma.attendanceRecord.create({
    data: {
      studentId,
      sessionId: session.id,
      scannedAt,
      latitude,
      longitude,
      accuracy: accuracy ?? null,
      distanceMeters,
      status: 'present',
      source: 'qr',
    },
  });
  const presentCount = await prisma.attendanceRecord.count({
    where: {
      sessionId: session.id,
      status: 'present',
      student: courseRosterAsOfSessionDate(session.courseId, session.date),
    },
  });
  emitAttendanceMarked({
    sessionId: session.id,
    recordId: record.id,
    studentId,
    studentName: studentDisplayName(student),
    status: 'present',
    source: 'qr',
    presentCount,
    courseId: session.courseId,
  });
  return {
    record,
    message: "Attendance marked successfully for today's session.",
  };
}

export async function validateAndCheckIn(
  studentId: string,
  input: { latitude: number; longitude: number; accuracy?: number },
) {
  const { latitude, longitude, accuracy } = input;
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      courseId: true,
      fullName: true,
      firstName: true,
      lastName: true,
      email: true,
    },
  });
  if (!student?.courseId) {
    throw new AppError(400, 'Student program is not configured');
  }
  const settings = await getSettings(student.courseId);
  if (!settings.attendanceLocationEnabled) {
    throw new AppError(
      400,
      'Location check-in is not available because campus geofence is disabled.',
      'GEOFENCE_REQUIRED',
    );
  }

  const { start, end } = istDayBounds();
  const session = await prisma.attendanceSession.findFirst({
    where: {
      courseId: student.courseId,
      markMode: 'check_in',
      active: true,
      date: { gte: start, lt: end },
    },
    orderBy: { startsAt: 'asc' },
  });
  if (!session) {
    throw new AppError(400, 'No active location check-in session right now.', 'INACTIVE');
  }

  assertSessionIsToday(session.date, 'marked');
  const now = new Date();
  if (now < session.startsAt || now > session.endsAt) {
    throw new AppError(
      400,
      'Attendance is only accepted during the scheduled session window.',
      'WINDOW_CLOSED',
      { startsAt: session.startsAt, endsAt: session.endsAt },
    );
  }

  const existing = await prisma.attendanceRecord.findUnique({
    where: { studentId_sessionId: { studentId, sessionId: session.id } },
  });
  if (existing) {
    if (existing.source === 'admin') {
      throw new AppError(
        403,
        'An administrator has set your attendance for this session.',
        'ATTENDANCE_LOCKED_BY_ADMIN',
      );
    }
    throw new AppError(409, 'Your attendance has already been recorded.', 'DUPLICATE_ATTENDANCE');
  }

  const distanceMeters = haversineMeters(
    settings.campusLatitude,
    settings.campusLongitude,
    latitude,
    longitude,
  );
  if (distanceMeters > settings.geofenceRadiusMeters) {
    throw new AppError(
      400,
      `You are outside the allowed campus area (${Math.round(distanceMeters)} m). Move closer and try again.`,
      'OUTSIDE_GEOFENCE',
      { distanceMeters: Math.round(distanceMeters), radiusMeters: settings.geofenceRadiusMeters },
    );
  }

  const scannedAt = new Date();
  const record = await prisma.attendanceRecord.create({
    data: {
      studentId,
      sessionId: session.id,
      scannedAt,
      latitude,
      longitude,
      accuracy: accuracy ?? null,
      distanceMeters,
      status: 'present',
      source: 'check_in',
    },
  });
  const presentCount = await prisma.attendanceRecord.count({
    where: {
      sessionId: session.id,
      status: 'present',
      student: courseRosterAsOfSessionDate(student.courseId, session.date),
    },
  });
  emitAttendanceMarked({
    sessionId: session.id,
    recordId: record.id,
    studentId,
    studentName: studentDisplayName(student),
    status: 'present',
    source: 'check_in',
    presentCount,
    courseId: student.courseId,
  });
  return {
    record,
    message: "Attendance marked successfully for today's session.",
  };
}

export async function hasTodayAttendanceMarked(studentId: string) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { courseId: true },
  });
  if (!student?.courseId) return false;
  const { start, end } = istDayBounds();
  const record = await prisma.attendanceRecord.findFirst({
    where: {
      studentId,
      status: 'present',
      session: {
        date: { gte: start, lt: end },
        courseId: student.courseId,
      },
    },
    select: { id: true },
  });
  return Boolean(record);
}

export async function assertTodayAttendanceMarked(studentId: string) {
  if (!(await hasTodayAttendanceMarked(studentId))) {
    throw new AppError(
      403,
      "Mark today's attendance before starting the quiz.",
      'ATTENDANCE_REQUIRED',
    );
  }
}

export async function adminMarkAttendance(input: {
  sessionId: string;
  studentId: string;
  adminId: string;
  status: 'present' | 'absent';
}) {
  const session = await prisma.attendanceSession.findUnique({ where: { id: input.sessionId } });
  if (!session) throw new AppError(404, 'Session not found');
  if (!session.courseId) throw new AppError(400, 'Session is missing course binding');
  const student = await prisma.student.findFirst({
    where: { id: input.studentId, ...realStudentWhere },
    select: {
      id: true,
      courseId: true,
      fullName: true,
      firstName: true,
      lastName: true,
      email: true,
    },
  });
  if (!student) throw new AppError(404, 'Student not found');
  if (!student.courseId || student.courseId !== session.courseId) {
    throw new AppError(400, 'Student is not enrolled in this session course');
  }

  const existing = await prisma.attendanceRecord.findUnique({
    where: { studentId_sessionId: { studentId: input.studentId, sessionId: input.sessionId } },
  });

  const record = await prisma.attendanceRecord.upsert({
    where: { studentId_sessionId: { studentId: input.studentId, sessionId: input.sessionId } },
    create: {
      studentId: input.studentId,
      sessionId: input.sessionId,
      status: input.status,
      source: 'admin',
      markedByAdminId: input.adminId,
      scannedAt: new Date(),
      latitude: null,
      longitude: null,
      distanceMeters: null,
      accuracy: null,
    },
    update: {
      status: input.status,
      source: 'admin',
      markedByAdminId: input.adminId,
      scannedAt: new Date(),
      latitude: null,
      longitude: null,
      distanceMeters: null,
      accuracy: null,
    },
  });

  const roster = await attendanceAdminStatus(input.sessionId, { roster: true });
  emitAttendanceMarked({
    sessionId: input.sessionId,
    recordId: record.id,
    studentId: input.studentId,
    studentName: studentDisplayName(student),
    status: input.status,
    source: 'admin',
    presentCount: roster.session.presentCount,
    courseId: session.courseId,
  });
  return {
    previous: existing ? { status: existing.status, source: existing.source } : null,
    roster,
  };
}

export function studentAttendanceDeepLink() {
  return `${resolveStudentAppUrl()}/attendance`;
}
