import crypto from 'crypto';
import type { Response } from 'express';
import { prisma } from './prisma.js';
import { getSettings } from './settings.js';

export const REFRESH_COOKIE_ADMIN = 'induction_rt_admin';
export const REFRESH_COOKIE_STUDENT = 'induction_rt_student';

export type RefreshAudience = 'admin' | 'student';

export function refreshCookieName(audience: RefreshAudience) {
  return audience === 'admin' ? REFRESH_COOKIE_ADMIN : REFRESH_COOKIE_STUDENT;
}

const REFRESH_ABS_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

export function hashToken(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function createOpaqueToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function parseBrowser(userAgent?: string | null) {
  const ua = userAgent || '';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Browser';
}

export function parseOs(userAgent?: string | null) {
  const ua = userAgent || '';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad/i.test(ua)) return 'iOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Unknown OS';
}

export function deviceLabel(userAgent?: string | null) {
  return `${parseBrowser(userAgent)} on ${parseOs(userAgent)}`;
}

export type SessionStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';

type SessionStatusRow = {
  revokedAt: Date | null;
  replacedById?: string | null;
  expiresAt: Date;
  absoluteExpiresAt: Date;
};

export function sessionStatus(row: SessionStatusRow, now = new Date()): SessionStatus {
  if (row.revokedAt && !row.replacedById) return 'REVOKED';
  if (row.absoluteExpiresAt <= now || row.expiresAt <= now) return 'EXPIRED';
  return 'ACTIVE';
}

function cookieSecure() {
  return process.env.NODE_ENV === 'production';
}

function refreshCookieBase() {
  const production = cookieSecure();
  return {
    httpOnly: true,
    secure: production,
    // SWA student/admin origins are cross-site to the API; Lax would drop the cookie.
    sameSite: (production ? 'none' : 'lax') as 'none' | 'lax',
    path: '/',
  };
}

export function setRefreshCookie(res: Response, rawToken: string, audience: RefreshAudience) {
  res.cookie(refreshCookieName(audience), rawToken, {
    ...refreshCookieBase(),
    maxAge: REFRESH_ABS_MS,
  });
}

export function clearRefreshCookie(res: Response, audience?: RefreshAudience) {
  const opts = refreshCookieBase();
  if (audience) {
    res.clearCookie(refreshCookieName(audience), opts);
  } else {
    res.clearCookie(REFRESH_COOKIE_ADMIN, opts);
    res.clearCookie(REFRESH_COOKIE_STUDENT, opts);
  }
}

export function readRefreshCookie(
  cookies: Record<string, string | undefined> | undefined,
  audience: RefreshAudience,
): string | undefined {
  if (!cookies) return undefined;
  return cookies[refreshCookieName(audience)] || undefined;
}

type CreateSessionInput = {
  adminUserId?: string;
  mentorUserId?: string;
  hodUserId?: string;
  chairmanUserId?: string;
  studentId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export async function createAuthSession(input: CreateSessionInput) {
  const rawRefresh = createOpaqueToken();
  const now = new Date();
  const session = await prisma.authSession.create({
    data: {
      adminUserId: input.adminUserId,
      mentorUserId: input.mentorUserId,
      hodUserId: input.hodUserId,
      chairmanUserId: input.chairmanUserId,
      studentId: input.studentId,
      familyId: crypto.randomUUID(),
      refreshTokenHash: hashToken(rawRefresh),
      expiresAt: new Date(now.getTime() + REFRESH_IDLE_MS),
      absoluteExpiresAt: new Date(now.getTime() + REFRESH_ABS_MS),
      lastUsedAt: now,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      browser: parseBrowser(input.userAgent),
      os: parseOs(input.userAgent),
      label: deviceLabel(input.userAgent),
    },
  });
  return { session, rawRefresh };
}

export async function revokeStudentSessions(studentId: string) {
  await prisma.authSession.updateMany({
    where: { studentId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAdminSessions(adminUserId: string) {
  await prisma.authSession.updateMany({
    where: { adminUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeMentorSessions(mentorUserId: string) {
  await prisma.authSession.updateMany({
    where: { mentorUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeHodSessions(hodUserId: string) {
  await prisma.authSession.updateMany({
    where: { hodUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeChairmanSessions(chairmanUserId: string) {
  await prisma.authSession.updateMany({
    where: { chairmanUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokePortalSessions(opts: {
  adminUserId?: string;
  mentorUserId?: string;
  hodUserId?: string;
  chairmanUserId?: string;
}) {
  if (opts.adminUserId) await revokeAdminSessions(opts.adminUserId);
  if (opts.mentorUserId) await revokeMentorSessions(opts.mentorUserId);
  if (opts.hodUserId) await revokeHodSessions(opts.hodUserId);
  if (opts.chairmanUserId) await revokeChairmanSessions(opts.chairmanUserId);
}

const ACTIVITY_TOUCH_MS = 60_000;

export async function touchSessionActivity(session: { id: string; lastUsedAt: Date | null }) {
  const now = new Date();
  if (session.lastUsedAt && now.getTime() - session.lastUsedAt.getTime() < ACTIVITY_TOUCH_MS) {
    return;
  }
  await prisma.authSession.updateMany({
    where: { id: session.id, revokedAt: null },
    data: { lastUsedAt: now },
  });
}

export async function revokeSessionById(id: string) {
  await prisma.authSession.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Users belonging to a course for emergency sign-out (students + course admins + mentors + hods). */
async function programActorIds(courseId: string) {
  const [students, admins, hods, mentors] = await Promise.all([
    prisma.student.findMany({
      where: { courseId },
      select: { id: true },
    }),
    prisma.adminUser.findMany({
      where: { role: 'admin', courseId },
      select: { id: true },
    }),
    prisma.hodUser.findMany({
      where: { courseId },
      select: { id: true },
    }),
    prisma.mentorUser.findMany({
      where: { group: { courseId } },
      select: { id: true },
    }),
  ]);
  return {
    studentIds: students.map((s) => s.id),
    adminUserIds: admins.map((a) => a.id),
    hodUserIds: hods.map((h) => h.id),
    mentorUserIds: mentors.map((m) => m.id),
  };
}

/** Revoke active sessions for one course; also kick the acting admin's other devices. Keep only `sessionId`. */
export async function revokeProgramSessionsExcept(
  courseId: string,
  sessionId: string,
  actingAdminUserId: string,
) {
  const { studentIds, adminUserIds, hodUserIds, mentorUserIds } = await programActorIds(courseId);
  const adminIds = [...new Set([...adminUserIds, actingAdminUserId])];

  if (
    studentIds.length === 0 &&
    adminIds.length === 0 &&
    hodUserIds.length === 0 &&
    mentorUserIds.length === 0
  ) {
    return;
  }

  await prisma.authSession.updateMany({
    where: {
      revokedAt: null,
      id: { not: sessionId },
      OR: [
        ...(studentIds.length > 0 ? [{ studentId: { in: studentIds } }] : []),
        ...(adminIds.length > 0 ? [{ adminUserId: { in: adminIds } }] : []),
        ...(hodUserIds.length > 0 ? [{ hodUserId: { in: hodUserIds } }] : []),
        ...(mentorUserIds.length > 0 ? [{ mentorUserId: { in: mentorUserIds } }] : []),
      ],
    },
    data: { revokedAt: new Date() },
  });
}

/**
 * Bump JWT session versions for one course (students + course admins + mentors + hods).
 * Does not bump `exceptAdminUserId` — caller should bump that admin separately and re-issue their token.
 */
export async function bumpProgramSessionVersionsExcept(
  courseId: string,
  exceptAdminUserId: string,
) {
  await prisma.student.updateMany({
    where: { courseId },
    data: { sessionVersion: { increment: 1 } },
  });
  await prisma.adminUser.updateMany({
    where: {
      id: { not: exceptAdminUserId },
      role: 'admin',
      courseId,
    },
    data: { sessionVersion: { increment: 1 } },
  });
  await prisma.hodUser.updateMany({
    where: {
      id: { not: exceptAdminUserId },
      courseId,
    },
    data: { sessionVersion: { increment: 1 } },
  });
  await prisma.mentorUser.updateMany({
    where: {
      id: { not: exceptAdminUserId },
      group: { courseId },
    },
    data: { sessionVersion: { increment: 1 } },
  });
}

export type SessionPolicyRole = 'student' | 'mentor' | 'admin';
export type SignOutRole = SessionPolicyRole | 'all';

/** Multi-device is allowed only when master AND the role toggle are both ON. */
export async function multiDeviceEnabledFor(
  role: SessionPolicyRole,
  courseId: string,
): Promise<boolean> {
  const settings = await getSettings(courseId);
  if (!settings.multiDeviceMaster) return false;
  if (role === 'student') return settings.multiDeviceStudent;
  if (role === 'mentor') return settings.multiDeviceMentor;
  return settings.multiDeviceAdmin;
}

/** When multi-device is off, a new login must revoke prior sessions for that user. */
export async function shouldKickPriorSessionsOnLogin(
  role: SessionPolicyRole,
  courseId: string | null | undefined,
): Promise<boolean> {
  if (!courseId) {
    // Global portal roles (super_admin / chairman) have no course policy — allow multi-device.
    return false;
  }
  return !(await multiDeviceEnabledFor(role, courseId));
}

/** Revoke prior sessions for single-device login. Caller must bump sessionVersion on the same user update. */
export async function revokePriorSessionsForLogin(opts: {
  studentId?: string;
  adminUserId?: string;
  mentorUserId?: string;
  hodUserId?: string;
  chairmanUserId?: string;
}) {
  if (opts.studentId) await revokeStudentSessions(opts.studentId);
  await revokePortalSessions(opts);
}

async function studentIdsForCourse(courseId: string) {
  const rows = await prisma.student.findMany({ where: { courseId }, select: { id: true } });
  return rows.map((r) => r.id);
}

async function mentorIdsForCourse(courseId: string) {
  const rows = await prisma.mentorUser.findMany({
    where: { group: { courseId } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

async function courseAdminIdsForCourse(courseId: string, exceptAdminUserId?: string) {
  const rows = await prisma.adminUser.findMany({
    where: {
      role: 'admin',
      courseId,
      ...(exceptAdminUserId ? { id: { not: exceptAdminUserId } } : {}),
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

async function courseHodIdsForCourse(courseId: string, exceptUserId?: string) {
  const rows = await prisma.hodUser.findMany({
    where: {
      courseId,
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function signOutStudentsForCourse(courseId: string) {
  const studentIds = await studentIdsForCourse(courseId);
  if (studentIds.length === 0) {
    await prisma.student.updateMany({
      where: { courseId },
      data: { sessionVersion: { increment: 1 } },
    });
    return;
  }
  await prisma.authSession.updateMany({
    where: { revokedAt: null, studentId: { in: studentIds } },
    data: { revokedAt: new Date() },
  });
  await prisma.student.updateMany({
    where: { courseId },
    data: { sessionVersion: { increment: 1 } },
  });
}

export async function signOutMentorsForCourse(courseId: string) {
  const mentorIds = await mentorIdsForCourse(courseId);
  if (mentorIds.length > 0) {
    await prisma.authSession.updateMany({
      where: { revokedAt: null, mentorUserId: { in: mentorIds } },
      data: { revokedAt: new Date() },
    });
  }
  await prisma.mentorUser.updateMany({
    where: { group: { courseId } },
    data: { sessionVersion: { increment: 1 } },
  });
}

/** Sign out course admins and HODs for a program. Optionally keep one admin fully signed in. */
export async function signOutCourseAdminsForCourse(courseId: string, exceptAdminUserId?: string) {
  const adminIds = await courseAdminIdsForCourse(courseId, exceptAdminUserId);
  const hodIds = await courseHodIdsForCourse(courseId, exceptAdminUserId);
  if (adminIds.length > 0) {
    await prisma.authSession.updateMany({
      where: { revokedAt: null, adminUserId: { in: adminIds } },
      data: { revokedAt: new Date() },
    });
  }
  if (hodIds.length > 0) {
    await prisma.authSession.updateMany({
      where: { revokedAt: null, hodUserId: { in: hodIds } },
      data: { revokedAt: new Date() },
    });
  }
  await prisma.adminUser.updateMany({
    where: {
      role: 'admin',
      courseId,
      ...(exceptAdminUserId ? { id: { not: exceptAdminUserId } } : {}),
    },
    data: { sessionVersion: { increment: 1 } },
  });
  await prisma.hodUser.updateMany({
    where: {
      courseId,
      ...(exceptAdminUserId ? { id: { not: exceptAdminUserId } } : {}),
    },
    data: { sessionVersion: { increment: 1 } },
  });
}

export async function signOutRolesForCourse(
  courseId: string,
  roles: SessionPolicyRole[],
  exceptAdminUserId?: string,
) {
  const unique = [...new Set(roles)];
  for (const role of unique) {
    if (role === 'student') await signOutStudentsForCourse(courseId);
    else if (role === 'mentor') await signOutMentorsForCourse(courseId);
    else await signOutCourseAdminsForCourse(courseId, exceptAdminUserId);
  }
}

export function sessionRolesAffectedBySettingsChange(
  previous: {
    nonAdminLoginsFrozen: boolean;
    multiDeviceMaster: boolean;
    multiDeviceStudent: boolean;
    multiDeviceMentor: boolean;
    multiDeviceAdmin: boolean;
  },
  next: {
    nonAdminLoginsFrozen: boolean;
    multiDeviceMaster: boolean;
    multiDeviceStudent: boolean;
    multiDeviceMentor: boolean;
    multiDeviceAdmin: boolean;
  },
): SessionPolicyRole[] {
  const roles = new Set<SessionPolicyRole>();
  if (previous.multiDeviceMaster !== next.multiDeviceMaster) {
    roles.add('student');
    roles.add('mentor');
    roles.add('admin');
  }
  if (
    previous.nonAdminLoginsFrozen !== next.nonAdminLoginsFrozen ||
    previous.multiDeviceStudent !== next.multiDeviceStudent
  ) {
    roles.add('student');
  }
  if (previous.multiDeviceMentor !== next.multiDeviceMentor) {
    roles.add('mentor');
  }
  if (previous.multiDeviceAdmin !== next.multiDeviceAdmin) {
    roles.add('admin');
  }
  return [...roles];
}

export async function revokeFamily(familyId: string) {
  await prisma.authSession.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function rotateRefreshToken(rawRefresh: string) {
  const hash = hashToken(rawRefresh);
  const existing = await prisma.authSession.findUnique({ where: { refreshTokenHash: hash } });
  if (!existing) return null;

  if (existing.replacedById) {
    await revokeFamily(existing.familyId);
    throw new Error('REUSE');
  }

  if (existing.revokedAt) {
    return null;
  }

  const now = new Date();
  if (existing.absoluteExpiresAt <= now || existing.expiresAt <= now) {
    await revokeSessionById(existing.id);
    return null;
  }

  const rawNext = createOpaqueToken();
  const next = await prisma.authSession.create({
    data: {
      adminUserId: existing.adminUserId,
      mentorUserId: existing.mentorUserId,
      hodUserId: existing.hodUserId,
      chairmanUserId: existing.chairmanUserId,
      studentId: existing.studentId,
      familyId: existing.familyId,
      refreshTokenHash: hashToken(rawNext),
      expiresAt: new Date(now.getTime() + REFRESH_IDLE_MS),
      absoluteExpiresAt: existing.absoluteExpiresAt,
      lastUsedAt: now,
      ipAddress: existing.ipAddress,
      userAgent: existing.userAgent,
      browser: existing.browser,
      os: existing.os,
      label: existing.label,
    },
  });

  await prisma.authSession.update({
    where: { id: existing.id },
    data: {
      replacedById: next.id,
      revokedAt: now,
    },
  });

  return { session: next, rawRefresh: rawNext };
}
