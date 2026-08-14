import crypto from 'crypto';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';
import { getSettings } from './settings.js';
import { haversineMeters } from './geo.js';
import { hashToken } from './auth-sessions.js';
import { istDayBounds, istYmd } from './ist-date.js';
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

export async function studentAttendanceContext(studentId: string) {
  const { start, end } = istDayBounds();
  const session = await prisma.attendanceSession.findFirst({
    where: { date: { gte: start, lt: end } },
    include: { records: { where: { studentId } } },
  });
  if (!session) {
    return {
      status: 'unavailable' as const satisfies StudentAttendanceStatus,
      canScan: false,
      message: 'No attendance session today.',
      session: null,
      record: null,
    };
  }

  const record = session.records[0] ?? null;
  const now = new Date();
  let status: StudentAttendanceStatus;
  let canScan = false;
  let message: string;

  if (record) {
    status = 'present';
    message = 'Your attendance has already been recorded for this session.';
  } else if (now < session.startsAt) {
    status = 'upcoming';
    message = 'Attendance has not opened yet.';
  } else if (now > session.endsAt || !session.active) {
    status = 'closed';
    message = 'Attendance for this session is currently closed.';
  } else {
    status = 'pending';
    canScan = true;
    message = 'Scan the QR displayed by ASM to mark attendance.';
  }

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
  input: { token: string; latitude: number; longitude: number; accuracy?: number },
) {
  const { token, latitude, longitude, accuracy } = input;
  const settings = await getSettings();
  const session = await prisma.attendanceSession.findUnique({
    where: { qrTokenHash: hashToken(token) },
  });
  if (!session) throw new AppError(400, 'Invalid or expired attendance QR.', 'INVALID_QR');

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
    distanceMeters = haversineMeters(session.latitude, session.longitude, latitude, longitude);
    if (distanceMeters > session.radiusMeters) {
      throw new AppError(
        400,
        `You are outside the allowed campus area (${Math.round(distanceMeters)} m). Move closer and try again.`,
        'OUTSIDE_GEOFENCE',
        { distanceMeters: Math.round(distanceMeters), radiusMeters: session.radiusMeters },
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
