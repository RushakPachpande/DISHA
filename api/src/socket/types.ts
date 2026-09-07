import type { JwtPayload, JwtRole } from '../lib/jwt.js';

export type SocketUser = JwtPayload & {
  courseId?: string | null;
  collegeId?: string | null;
};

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

export type InterServerEvents = Record<string, never>;

export type SocketData = {
  user: SocketUser;
};

export function userRoom(userId: string) {
  return `user:${userId}`;
}

export function courseRoom(courseId: string) {
  return `course:${courseId}`;
}

export function adminCourseRoom(courseId: string) {
  return `admin:course:${courseId}`;
}

export function sessionRoom(sessionId: string) {
  return `session:${sessionId}`;
}

export function isStaffRole(role: JwtRole) {
  return (
    role === 'admin' ||
    role === 'mentor' ||
    role === 'chairman' ||
    role === 'super_admin' ||
    role === 'hod'
  );
}
