import type { Socket } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { verifyToken, isAdminPortalRole, type JwtPayload } from '../lib/jwt.js';
import { sessionStatus } from '../lib/auth-sessions.js';
import { findPortalUserById, kindFromRole, sessionMatchesSubject } from '../lib/portal-identity.js';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
  SocketUser,
} from './types.js';

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

function readHandshakeToken(socket: AppSocket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) return authToken.trim();
  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7);
  return null;
}

async function resolveSocketUser(payload: JwtPayload): Promise<SocketUser> {
  if (!payload.sid) throw new Error('Unauthorized');

  const session = await prisma.authSession.findUnique({ where: { id: payload.sid } });
  if (!session) throw new Error('Unauthorized');
  const status = sessionStatus(session);
  if (status === 'REVOKED' || status === 'EXPIRED') throw new Error('Unauthorized');

  if (payload.typ === 'student' && payload.role === 'mentor') {
    const mentor = await findPortalUserById(payload.sub, 'mentor');
    if (!mentor || !mentor.isActive || mentor.role !== 'mentor') throw new Error('Unauthorized');
    if (payload.sessionVersion != null && mentor.sessionVersion !== payload.sessionVersion) {
      throw new Error('Unauthorized');
    }
    if (!sessionMatchesSubject(session, { id: mentor.id, kind: 'mentor' })) {
      throw new Error('Unauthorized');
    }
    return {
      ...payload,
      courseId: mentor.courseId,
      collegeId: mentor.course?.collegeId ?? null,
    };
  }

  if (payload.typ === 'student') {
    const student = await prisma.student.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        isActive: true,
        sessionVersion: true,
        courseId: true,
        collegeId: true,
      },
    });
    if (!student || !student.isActive) throw new Error('Unauthorized');
    if (payload.sessionVersion != null && student.sessionVersion !== payload.sessionVersion) {
      throw new Error('Unauthorized');
    }
    if (session.studentId !== student.id) throw new Error('Unauthorized');
    return { ...payload, courseId: student.courseId, collegeId: student.collegeId };
  }

  const portal = await findPortalUserById(payload.sub, payload.role);
  if (!portal || !portal.isActive || !isAdminPortalRole(portal.role))
    throw new Error('Unauthorized');
  if (payload.sessionVersion != null && portal.sessionVersion !== payload.sessionVersion) {
    throw new Error('Unauthorized');
  }
  if (!sessionMatchesSubject(session, { id: portal.id, kind: kindFromRole(portal.role) })) {
    throw new Error('Unauthorized');
  }
  return {
    ...payload,
    role: portal.role as JwtPayload['role'],
    courseId: portal.courseId,
    collegeId: portal.course?.collegeId ?? null,
  };
}

export async function socketAuthMiddleware(socket: AppSocket, next: (err?: Error) => void) {
  try {
    const token = readHandshakeToken(socket);
    if (!token) return next(new Error('Unauthorized'));
    const payload = verifyToken(token);
    const user = await resolveSocketUser(payload);
    socket.data.user = user;
    next();
  } catch {
    next(new Error('Unauthorized'));
  }
}
