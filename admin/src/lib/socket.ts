import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, readAccessToken } from '@/lib/api';

export type InvalidatePayload = {
  tags: string[];
  ids?: string[];
  courseId?: string;
};

export type AttendanceMarkedPayload = {
  sessionId: string;
  recordId: string;
  studentId: string;
  studentName: string;
  status: 'present' | 'absent';
  source: string;
  presentCount: number;
  courseId?: string | null;
};

export type AttendanceSessionChangedPayload = {
  sessionId: string;
  active: boolean;
  courseId: string | null;
};

export type AttendanceQrRotatedPayload = {
  sessionId: string;
  qrGeneration: number;
  courseId?: string | null;
};

export type LeaderboardUpdatedPayload = {
  courseId: string;
  date?: string;
  quizId?: string;
  kind?: 'individual' | 'group';
  period?: 'daily' | 'overall';
};

export type QuizChangedPayload = {
  quizId: string;
  courseId: string | null;
  status?: string;
};

export type AttemptFinalizedPayload = {
  attemptId: string;
  quizId?: string;
  assessmentId?: string;
  studentId: string;
  courseId: string | null;
};

export type ReflectionGradedPayload = {
  submissionId: string;
  studentId: string;
  courseId: string | null;
  status: string;
};

export type SessionKickPayload = {
  reason: string;
  sessionId?: string;
};

export type NotificationNewPayload = {
  id: string;
  title: string;
  body: string;
};

export type ServerToClientEvents = {
  invalidate: (payload: InvalidatePayload) => void;
  'attendance:marked': (payload: AttendanceMarkedPayload) => void;
  'attendance:session:changed': (payload: AttendanceSessionChangedPayload) => void;
  'attendance:qr:rotated': (payload: AttendanceQrRotatedPayload) => void;
  'leaderboard:updated': (payload: LeaderboardUpdatedPayload) => void;
  'quiz:changed': (payload: QuizChangedPayload) => void;
  'attempt:finalized': (payload: AttemptFinalizedPayload) => void;
  'reflection:graded': (payload: ReflectionGradedPayload) => void;
  'session:kick': (payload: SessionKickPayload) => void;
  'notification:new': (payload: NotificationNewPayload) => void;
};

export type ClientToServerEvents = {
  'subscribe:filter': (payload: { courseIds: string[] }, ack?: (ok: boolean) => void) => void;
  'unsubscribe:filter': (payload: { courseIds: string[] }, ack?: (ok: boolean) => void) => void;
  'subscribe:session': (payload: { sessionId: string }, ack?: (ok: boolean) => void) => void;
  'unsubscribe:session': (payload: { sessionId: string }, ack?: (ok: boolean) => void) => void;
};

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: AppSocket | null = null;

function socketUrl() {
  return API_URL || window.location.origin;
}

export function getSocket(): AppSocket | null {
  return socket;
}

export function isSocketConnected() {
  return Boolean(socket?.connected);
}

export function connectSocket() {
  const token = readAccessToken();
  if (!token) return null;

  if (socket) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(socketUrl(), {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    withCredentials: true,
    autoConnect: true,
    auth: () => ({ token: readAccessToken() ?? '' }),
  }) as AppSocket;

  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

export function subscribeProgramFilter(courseIds: string[]) {
  socket?.emit('subscribe:filter', { courseIds });
}

export function unsubscribeProgramFilter(courseIds: string[]) {
  socket?.emit('unsubscribe:filter', { courseIds });
}

export function subscribeSession(sessionId: string) {
  socket?.emit('subscribe:session', { sessionId });
}

export function unsubscribeSession(sessionId: string) {
  socket?.emit('unsubscribe:session', { sessionId });
}

export function useSocketEvent<E extends keyof ServerToClientEvents>(
  event: E,
  handler: ServerToClientEvents[E],
  enabled = true,
) {
  useEffect(() => {
    if (!enabled) return;
    const s = connectSocket();
    if (!s) return;
    s.on(event, handler as never);
    return () => {
      s.off(event, handler as never);
    };
  }, [event, handler, enabled]);
}
