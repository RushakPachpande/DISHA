import type { Socket } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import {
  adminCourseRoom,
  courseRoom,
  isStaffRole,
  sessionRoom,
  userRoom,
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
} from './types.js';

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export async function joinDefaultRooms(socket: AppSocket) {
  const user = socket.data.user;
  await socket.join(userRoom(user.sub));

  if (user.role === 'super_admin') return;

  if (user.courseId) {
    await socket.join(courseRoom(user.courseId));
    if (isStaffRole(user.role)) {
      await socket.join(adminCourseRoom(user.courseId));
    }
  }
}

function canAccessCourse(socket: AppSocket, courseId: string): boolean {
  const user = socket.data.user;
  if (user.role === 'super_admin') return true;
  return Boolean(user.courseId && user.courseId === courseId);
}

export async function joinCourseRooms(socket: AppSocket, courseIds: string[]): Promise<boolean> {
  const allowed = courseIds.filter((id) => canAccessCourse(socket, id));
  if (allowed.length === 0) return false;
  for (const courseId of allowed) {
    await socket.join(courseRoom(courseId));
    if (isStaffRole(socket.data.user.role)) {
      await socket.join(adminCourseRoom(courseId));
    }
  }
  return true;
}

export async function leaveCourseRooms(socket: AppSocket, courseIds: string[]) {
  for (const courseId of courseIds) {
    if (!canAccessCourse(socket, courseId)) continue;
    // Super admins leave on unsubscribe; locked admins keep their assigned course.
    if (socket.data.user.role !== 'super_admin' && socket.data.user.courseId === courseId) continue;
    await socket.leave(courseRoom(courseId));
    await socket.leave(adminCourseRoom(courseId));
  }
}

export async function joinSessionRoom(socket: AppSocket, sessionId: string): Promise<boolean> {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    select: { id: true, courseId: true },
  });
  if (!session?.courseId) return false;
  const user = socket.data.user;
  if (user.role === 'super_admin' || canAccessCourse(socket, session.courseId)) {
    await socket.join(sessionRoom(sessionId));
    return true;
  }
  if (user.role === 'student' && user.courseId === session.courseId) {
    await socket.join(sessionRoom(sessionId));
    return true;
  }
  return false;
}

export async function leaveSessionRoom(socket: AppSocket, sessionId: string) {
  await socket.leave(sessionRoom(sessionId));
}

export function registerRoomHandlers(socket: AppSocket) {
  socket.on('subscribe:filter', async (payload, ack) => {
    const courseIds = Array.isArray(payload?.courseIds)
      ? payload.courseIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    const ok = await joinCourseRooms(socket, courseIds);
    ack?.(ok);
  });

  socket.on('unsubscribe:filter', async (payload, ack) => {
    const courseIds = Array.isArray(payload?.courseIds)
      ? payload.courseIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    await leaveCourseRooms(socket, courseIds);
    ack?.(true);
  });

  socket.on('subscribe:session', async (payload, ack) => {
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : '';
    if (!sessionId) {
      ack?.(false);
      return;
    }
    const ok = await joinSessionRoom(socket, sessionId);
    ack?.(ok);
  });

  socket.on('unsubscribe:session', async (payload, ack) => {
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : '';
    if (sessionId) await leaveSessionRoom(socket, sessionId);
    ack?.(true);
  });
}
