import crypto from 'crypto';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { getSettings } from './settings.js';
import { haversineMeters } from './geo.js';
import { hashToken } from './auth-sessions.js';
import { istDayBounds, istDateTime, istDisplayDate, istYmd } from './ist-date.js';
import { env } from '../config/env.js';
import { resolveStudentAppUrl } from './app-url.js';

export type AdminSessionStatus = 'inactive' | 'active' | 'closed';
export type StudentAttendanceStatus = 'unavailable' | 'upcoming' | 'pending' | 'present' | 'closed';

export function newAttendanceToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function combineDateTime(dateYmd: string, hm: string): Date {
  const [y, mo, d] = dateYmd.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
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
  return { date: new Date(input.scheduledDate), startsAt, endsAt };
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function formatSessionHm(value: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${pad2(Number(hour))}:${pad2(Number(minute))}`;
}

export function encodeAttendanceQrPayload(
  session: { name: string; date: Date; startsAt: Date; endsAt: Date },
  token: string,
) {
  return [
    'PGDM1',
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

export function pickLiveOrLatestSession<T extends { active: boolean; startsAt: Date; endsAt: Date }>(
  sessions: T[],
  now = new Date(),
) {
  return sessions.find((s) => sessionIsLive(s, now)) ?? sessions[sessions.length - 1] ?? null;
}

export function sessionStatus(session: { active: boolean; startsAt: Date; endsAt: Date }): AdminSessionStatus {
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
    _count?: { records: number };
  },
>(session: T, presentCount?: number) {
  return {
    id: session.id,
    name: session.name,
    date: session.date,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    active: session.active,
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

export function serializeAttendanceMark(record: {
  id: string;
  scannedAt: Date;
  student: {
    fullName: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string;
  };
}) {
  return {
    id: record.id,
    scannedAt: record.scannedAt,
    studentName: studentDisplayName(record.student),
  };
}

function unavailableContext() {
  return {
    status: 'unavailable' as const satisfies StudentAttendanceStatus,
    canScan: false,
    message: 'No attendance session today.',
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
  session: { active: boolean; startsAt: Date; endsAt: Date },
  hasRecord: boolean,
  now: Date,
) {
  if (hasRecord) {
    return {
      status: 'present' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'Your attendance has already been recorded for this session.',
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
    message: 'Scan the QR displayed by ASM to mark attendance.',
  };
}

export async function studentAttendanceHistory(studentId: string) {
  const now = new Date();
  const sessions = await prisma.attendanceSession.findMany({
    where: { startsAt: { lte: now } },
    include: { records: { where: { studentId }, select: { scannedAt: true }, take: 1 } },
    orderBy: [{ date: 'desc' }, { startsAt: 'desc' }],
  });
  return {
    sessions: sessions.map((session) => {
      const record = session.records[0] ?? null;
      return {
        id: session.id,
        name: session.name,
        date: session.date,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        present: Boolean(record),
        scannedAt: record?.scannedAt ?? null,
      };
    }),
  };
}

export function sessionExportFilename(session: { date: Date; name: string }) {
  const slug = session.name.trim().replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '') || 'session';
  return `attendance-${istYmd(session.date)}-${slug}`;
}

export async function sessionAttendanceExport(sessionId: string) {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: { _count: { select: { records: true } } },
  });
  if (!session) throw new AppError(404, 'Session not found');
  if (session.active) {
    throw new AppError(409, 'Deactivate the session before exporting', 'SESSION_ACTIVE');
  }
  if (session._count.records < 1) {
    throw new AppError(400, 'No attendance marked for this session', 'NO_MARKS');
  }

  const students = await prisma.student.findMany({
    include: { attendanceRecords: { where: { sessionId: session.id } }, group: true },
    orderBy: { fullName: 'asc' },
  });
  const sessionLabel = `${istDisplayDate(session.date)} - ${session.name}`;
  const rows = students.map((student) => {
    const record = student.attendanceRecords[0];
    return {
      name: student.fullName ?? '',
      email: student.email,
      group: student.group?.name ?? '',
      session: sessionLabel,
      status: record ? 'Present' : 'Absent',
      markedAt: record ? istDateTime(record.scannedAt) : '',
    };
  });
  return { rows, filename: sessionExportFilename(session) };
}

export async function studentAttendanceContext(studentId: string) {
  const { start, end } = istDayBounds();
  const sessions = await prisma.attendanceSession.findMany({
    where: { date: { gte: start, lt: end } },
    include: { records: { where: { studentId } } },
    orderBy: { startsAt: 'asc' },
  });
  const now = new Date();
  const session = pickTodayStudentSession(sessions, now);
  if (!session) return unavailableContext();

  const record = session.records[0] ?? null;
  const { status, canScan, message } = contextStatusForSession(session, Boolean(record), now);
  return {
    status,
    canScan,
    message,
    session: {
      id: session.id,
      name: session.name,
      startsAt: session.startsAt,
      endsAt: session.endsAt,
      active: session.active,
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
  const settings = await getSettings();
  const session = await prisma.attendanceSession.findUnique({
    where: { qrTokenHash: hashToken(token) },
  });
  if (!session) throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');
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
    throw new AppError(409, 'Your attendance has already been recorded.', 'DUPLICATE_ATTENDANCE');
  }

  let distanceMeters = 0;
  if (settings.attendanceLocationEnabled) {
    if (accuracy != null && accuracy > env.ATTENDANCE_MAX_GPS_ACCURACY_M) {
      throw new AppError(
        400,
        `Your location is too imprecise (${Math.round(accuracy)} m). Wait for a better GPS signal and try again.`,
        'POOR_GPS_ACCURACY',
        {
          accuracyMeters: Math.round(accuracy),
          maxAccuracyMeters: env.ATTENDANCE_MAX_GPS_ACCURACY_M,
        },
      );
    }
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
    },
  });
  return {
    record,
    message: "Attendance marked successfully for today's session.",
  };
}

export async function hasTodayAttendanceMarked(studentId: string) {
  const { start, end } = istDayBounds();
  const record = await prisma.attendanceRecord.findFirst({
    where: { studentId, session: { date: { gte: start, lt: end } }, status: 'present' },
    select: { id: true },
  });
  return Boolean(record);
}

export async function assertTodayAttendanceMarked(studentId: string) {
  if (!(await hasTodayAttendanceMarked(studentId))) {
    throw new AppError(403, "Mark today's attendance before starting the quiz.", 'ATTENDANCE_REQUIRED');
  }
}

export function studentAttendanceDeepLink() {
  return `${resolveStudentAppUrl()}/attendance`;
}
