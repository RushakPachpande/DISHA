import type { Server } from 'socket.io';
import {
  adminCourseRoom,
  courseRoom,
  sessionRoom,
  userRoom,
  type AttemptFinalizedPayload,
  type AttendanceMarkedPayload,
  type AttendanceQrRotatedPayload,
  type AttendanceSessionChangedPayload,
  type ClientToServerEvents,
  type InterServerEvents,
  type InvalidatePayload,
  type LeaderboardUpdatedPayload,
  type NotificationNewPayload,
  type QuizChangedPayload,
  type ReflectionGradedPayload,
  type ServerToClientEvents,
  type SessionKickPayload,
  type SocketData,
} from './types.js';

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

let ioRef: AppServer | null = null;

export function setSocketServer(io: AppServer | null) {
  ioRef = io;
}

export function getSocketServer(): AppServer | null {
  return ioRef;
}

function safeEmit(room: string, event: keyof ServerToClientEvents, payload: unknown) {
  if (!ioRef) return;
  ioRef.to(room).emit(event, payload as never);
}

export function emitToUser(userId: string, event: keyof ServerToClientEvents, payload: unknown) {
  safeEmit(userRoom(userId), event, payload);
}

export function emitToCourse(
  courseId: string,
  event: keyof ServerToClientEvents,
  payload: unknown,
) {
  safeEmit(courseRoom(courseId), event, payload);
}

export function emitToAdminCourse(
  courseId: string,
  event: keyof ServerToClientEvents,
  payload: unknown,
) {
  safeEmit(adminCourseRoom(courseId), event, payload);
}

export function emitToSession(
  sessionId: string,
  event: keyof ServerToClientEvents,
  payload: unknown,
) {
  safeEmit(sessionRoom(sessionId), event, payload);
}

export function broadcast(event: keyof ServerToClientEvents, payload: unknown) {
  if (!ioRef) return;
  ioRef.emit(event, payload as never);
}

export function emitInvalidate(
  target: { courseId?: string | null; userId?: string; adminCourse?: boolean },
  payload: InvalidatePayload,
) {
  if (target.userId) emitToUser(target.userId, 'invalidate', payload);
  if (target.courseId) {
    if (target.adminCourse) emitToAdminCourse(target.courseId, 'invalidate', payload);
    else emitToCourse(target.courseId, 'invalidate', payload);
  }
}

export function emitAttendanceMarked(payload: AttendanceMarkedPayload) {
  emitToSession(payload.sessionId, 'attendance:marked', payload);
  if (payload.courseId) {
    emitToAdminCourse(payload.courseId, 'attendance:marked', payload);
    emitToCourse(payload.courseId, 'invalidate', {
      tags: ['attendance', 'dashboard'],
      courseId: payload.courseId,
      ids: [payload.sessionId],
    });
  }
  emitToUser(payload.studentId, 'attendance:marked', payload);
}

export function emitAttendanceSessionChanged(payload: AttendanceSessionChangedPayload) {
  if (payload.courseId) {
    emitToCourse(payload.courseId, 'attendance:session:changed', payload);
    emitToAdminCourse(payload.courseId, 'attendance:session:changed', payload);
    emitInvalidate(
      { courseId: payload.courseId },
      { tags: ['attendance', 'dashboard'], courseId: payload.courseId, ids: [payload.sessionId] },
    );
  }
  emitToSession(payload.sessionId, 'attendance:session:changed', payload);
}

export function emitAttendanceQrRotated(payload: AttendanceQrRotatedPayload) {
  emitToSession(payload.sessionId, 'attendance:qr:rotated', payload);
  if (payload.courseId) {
    emitToAdminCourse(payload.courseId, 'attendance:qr:rotated', payload);
  }
}

export function emitLeaderboardUpdated(payload: LeaderboardUpdatedPayload) {
  emitToCourse(payload.courseId, 'leaderboard:updated', payload);
  emitToAdminCourse(payload.courseId, 'leaderboard:updated', payload);
  emitInvalidate(
    { courseId: payload.courseId },
    { tags: ['leaderboards', 'dashboard'], courseId: payload.courseId },
  );
}

export function emitQuizChanged(payload: QuizChangedPayload) {
  if (payload.courseId) {
    emitToCourse(payload.courseId, 'quiz:changed', payload);
    emitToAdminCourse(payload.courseId, 'quiz:changed', payload);
    emitInvalidate(
      { courseId: payload.courseId },
      { tags: ['quizzes', 'dashboard'], courseId: payload.courseId, ids: [payload.quizId] },
    );
  }
}

export function emitAttemptFinalized(payload: AttemptFinalizedPayload) {
  emitToUser(payload.studentId, 'attempt:finalized', payload);
  if (payload.courseId) {
    emitToCourse(payload.courseId, 'attempt:finalized', payload);
    emitToAdminCourse(payload.courseId, 'attempt:finalized', payload);
    emitInvalidate(
      { courseId: payload.courseId, userId: payload.studentId },
      {
        tags: ['attempts', 'quizzes', 'assessments', 'leaderboards', 'dashboard'],
        courseId: payload.courseId,
        ids: [payload.attemptId],
      },
    );
  }
}

export function emitReflectionGraded(payload: ReflectionGradedPayload) {
  emitToUser(payload.studentId, 'reflection:graded', payload);
  if (payload.courseId) {
    emitToAdminCourse(payload.courseId, 'reflection:graded', payload);
    emitInvalidate(
      { courseId: payload.courseId, userId: payload.studentId },
      {
        tags: ['reflections', 'leaderboards', 'dashboard'],
        courseId: payload.courseId,
        ids: [payload.submissionId],
      },
    );
  }
}

export function emitSessionKick(userId: string, payload: SessionKickPayload) {
  emitToUser(userId, 'session:kick', payload);
}

export function emitNotification(userId: string, payload: NotificationNewPayload) {
  emitToUser(userId, 'notification:new', payload);
}
