import crypto from 'crypto';
import type { Response } from 'express';
import { prisma } from './prisma.js';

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

/** Users belonging to a course for emergency sign-out (students + course admins + mentors). */
async function programActorIds(courseId: string) {
  const [students, admins] = await Promise.all([
    prisma.student.findMany({
      where: { courseId },
      select: { id: true },
    }),
    prisma.adminUser.findMany({
      where: {
        OR: [
          { role: 'admin', courseId },
          { role: 'mentor', group: { courseId } },
        ],
      },
      select: { id: true },
    }),
  ]);
  return {
    studentIds: students.map((s) => s.id),
    adminUserIds: admins.map((a) => a.id),
  };
}

/** Revoke active sessions for one course; also kick the acting admin's other devices. Keep only `sessionId`. */
export async function revokeProgramSessionsExcept(
  courseId: string,
  sessionId: string,
  actingAdminUserId: string,
) {
  const { studentIds, adminUserIds } = await programActorIds(courseId);
  const adminIds = [...new Set([...adminUserIds, actingAdminUserId])];

  if (studentIds.length === 0 && adminIds.length === 0) return;

  await prisma.authSession.updateMany({
    where: {
      revokedAt: null,
      id: { not: sessionId },
      OR: [
        ...(studentIds.length > 0 ? [{ studentId: { in: studentIds } }] : []),
        ...(adminIds.length > 0 ? [{ adminUserId: { in: adminIds } }] : []),
      ],
    },
    data: { revokedAt: new Date() },
  });
}

/**
 * Bump JWT session versions for one course (students + course admins + mentors).
 * Does not bump `exceptAdminUserId` — caller should bump that admin separately and re-issue their token.
 */
export async function bumpProgramSessionVersionsExcept(courseId: string, exceptAdminUserId: string) {
  await prisma.student.updateMany({
    where: { courseId },
    data: { sessionVersion: { increment: 1 } },
  });
  await prisma.adminUser.updateMany({
    where: {
      id: { not: exceptAdminUserId },
      OR: [
        { role: 'admin', courseId },
        { role: 'mentor', group: { courseId } },
      ],
    },
    data: { sessionVersion: { increment: 1 } },
  });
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
