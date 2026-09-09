import { NextFunction, Request, Response } from 'express';
import {
  verifyToken,
  JwtPayload,
  JwtRole,
  isAdminPortalRole,
  tryVerifyMediaToken,
  type MediaJwtPayload,
} from '../lib/jwt.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { sessionStatus, touchSessionActivity } from '../lib/auth-sessions.js';
import {
  findPortalUserById,
  sessionMatchesSubject,
  type PortalIdentityKind,
} from '../lib/portal-identity.js';

export type AuthedRequest = Request & {
  auth?: JwtPayload;
  mediaAuth?: MediaJwtPayload;
};

function readAccessToken(req: Request, allowQueryToken: boolean) {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  if (!allowQueryToken) return null;
  const query = req.query.access_token;
  return typeof query === 'string' && query.trim() ? query.trim() : null;
}

function kindFromJwtRole(role: string): PortalIdentityKind {
  if (role === 'mentor') return 'mentor';
  if (role === 'hod') return 'hod';
  if (role === 'chairman') return 'chairman';
  return 'admin';
}

async function authenticate(req: AuthedRequest, allowQueryToken = false) {
  const token = readAccessToken(req, allowQueryToken);
  if (!token) {
    throw new AppError(401, 'Sign in required. Your session is missing or expired.');
  }
  const payload = verifyToken(token);

  if (!payload.sid) {
    throw new AppError(
      401,
      'Your session is invalid. Sign out and sign in again.',
      'SESSION_INVALID',
    );
  }

  const session = await prisma.authSession.findUnique({ where: { id: payload.sid } });
  if (!session) {
    throw new AppError(401, 'Session expired. Please sign in again.', 'SESSION_EXPIRED');
  }
  const status = sessionStatus(session);
  if (status === 'REVOKED') {
    throw new AppError(401, 'Session ended. Please sign in again.', 'SESSION_REVOKED');
  }
  if (status === 'EXPIRED') {
    throw new AppError(401, 'Session expired. Please sign in again.', 'SESSION_EXPIRED');
  }

  if (payload.typ === 'student' && payload.role === 'mentor') {
    const mentor = await findPortalUserById(payload.sub, 'mentor');
    if (!mentor || !mentor.isActive || mentor.role !== 'mentor') {
      throw new AppError(401, 'Mentor account not found or inactive. Contact an administrator.');
    }
    if (payload.sessionVersion != null && mentor.sessionVersion !== payload.sessionVersion) {
      throw new AppError(401, 'Session expired. Signed in elsewhere.', 'SESSION_KICKED');
    }
    if (!sessionMatchesSubject(session, { id: mentor.id, kind: 'mentor' })) {
      throw new AppError(
        401,
        'Your session is invalid. Sign out and sign in again.',
        'SESSION_INVALID',
      );
    }
  } else if (payload.typ === 'student') {
    const student = await prisma.student.findUnique({ where: { id: payload.sub } });
    if (!student || !student.isActive) {
      throw new AppError(401, 'Student account not found or inactive. Contact an administrator.');
    }
    if (payload.sessionVersion != null && student.sessionVersion !== payload.sessionVersion) {
      throw new AppError(401, 'Session expired. Signed in elsewhere.', 'SESSION_KICKED');
    }
    if (session.studentId !== student.id) {
      throw new AppError(
        401,
        'Your session is invalid. Sign out and sign in again.',
        'SESSION_INVALID',
      );
    }
  } else {
    const portal = await findPortalUserById(payload.sub, payload.role);
    if (!portal || !portal.isActive || !isAdminPortalRole(portal.role)) {
      throw new AppError(401, 'Admin account not found or inactive. Contact a super admin.');
    }
    if (payload.sessionVersion != null && portal.sessionVersion !== payload.sessionVersion) {
      throw new AppError(401, 'Session expired. Signed in elsewhere.', 'SESSION_KICKED');
    }
    if (!sessionMatchesSubject(session, { id: portal.id, kind: kindFromJwtRole(portal.role) })) {
      throw new AppError(
        401,
        'Your session is invalid. Sign out and sign in again.',
        'SESSION_INVALID',
      );
    }
    // Prefer live DB role so promotions (e.g. to super_admin) apply without forced re-login.
    req.auth = { ...payload, role: portal.role as JwtRole };
    await touchSessionActivity(session);
    return;
  }

  await touchSessionActivity(session);
  req.auth = payload;
}

export async function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    await authenticate(req);
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(new AppError(401, 'Sign in required. Please try again.'));
  }
}

export async function requireMediaAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    const token = readAccessToken(req, true);
    if (token) {
      const media = tryVerifyMediaToken(token);
      if (media) {
        req.mediaAuth = media;
        next();
        return;
      }
    }
    await authenticate(req, true);
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    next(new AppError(401, 'Sign in required to access this media.'));
  }
}

export function requireRoles(...roles: JwtRole[]) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return next(
        new AppError(
          403,
          'You do not have permission for this action. Sign in with an account that has the required role.',
        ),
      );
    }
    next();
  };
}

export const requireAdmin = requireRoles('admin', 'super_admin');
export const requireSuperAdmin = requireRoles('super_admin');
export const requireAdminOrChairman = requireRoles('admin', 'chairman', 'super_admin', 'hod');
export const requireAdminOrHod = requireRoles('admin', 'super_admin', 'hod');
export const requireStaff = requireRoles('admin', 'mentor', 'super_admin');
export const requireStaffOrChairman = requireRoles(
  'admin',
  'mentor',
  'chairman',
  'super_admin',
  'hod',
);
export const requireStaffOrHod = requireRoles('admin', 'mentor', 'super_admin', 'hod');
export const requireMentor = requireRoles('mentor');
export const requireStudent = requireRoles('student');
