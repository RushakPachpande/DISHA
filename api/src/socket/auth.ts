import type { Socket } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { verifyToken, isAdminPortalRole, type JwtPayload } from '../lib/jwt.js';
import { sessionStatus } from '../lib/auth-sessions.js';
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
    const admin = await prisma.adminUser.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        isActive: true,
        role: true,
        sessionVersion: true,
        courseId: true,
        group: { select: { courseId: true, course: { select: { collegeId: true } } } },
      },
    });
    if (!admin || !admin.isActive || admin.role !== 'mentor') throw new Error('Unauthorized');
    if (payload.sessionVersion != null && admin.sessionVersion !== payload.sessionVersion) {
      throw new Error('Unauthorized');
    }
    if (session.adminUserId !== admin.id) throw new Error('Unauthorized');
    const courseId = admin.group?.courseId ?? admin.courseId ?? null;
    const collegeId = admin.group?.course?.collegeId ?? null;
    return { ...payload, courseId, collegeId };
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

  const admin = await prisma.adminUser.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      isActive: true,
      role: true,
      sessionVersion: true,
      courseId: true,
      course: { select: { collegeId: true } },
    },
  });
  if (!admin || !admin.isActive || !isAdminPortalRole(admin.role)) throw new Error('Unauthorized');
  if (payload.sessionVersion != null && admin.sessionVersion !== payload.sessionVersion) {
    throw new Error('Unauthorized');
  }
  if (session.adminUserId !== admin.id) throw new Error('Unauthorized');
  return {
    ...payload,
    role: admin.role as JwtPayload['role'],
    courseId: admin.courseId,
    collegeId: admin.course?.collegeId ?? null,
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
