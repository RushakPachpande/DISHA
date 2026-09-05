import { useCallback, useEffect } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useSocket } from '@/components/socket-provider';
import type { AttendanceMarkAnnouncer } from '@/lib/attendance-mark-toasts';
import type {
  AttendanceMark,
  AttendanceStatusResponse,
} from '@/lib/attendance-qr-session';
import {
  isSocketConnected,
  useSocketEvent,
  type AttendanceMarkedPayload,
  type AttendanceQrRotatedPayload,
  type AttendanceSessionChangedPayload,
} from '@/lib/socket';

/** Poll interval for live attendance status: fast when offline, slow when socket-connected. */
export function livePollMs() {
  return isSocketConnected() ? 15_000 : 2_000;
}

function markSource(source: string): AttendanceMark['source'] {
  if (source === 'admin' || source === 'check_in' || source === 'qr') return source;
  return 'qr';
}

function patchStatusCache(
  previous: AttendanceStatusResponse | undefined,
  payload: AttendanceMarkedPayload,
): AttendanceStatusResponse | undefined {
  if (!previous) return previous;
  const scannedAt = new Date().toISOString();
  const recentMarks =
    payload.status === 'present'
      ? [
          {
            id: payload.recordId,
            studentId: payload.studentId,
            studentName: payload.studentName,
            scannedAt,
            status: 'present' as const,
            source: markSource(payload.source),
          },
          ...previous.recentMarks.filter((mark) => mark.id !== payload.recordId),
        ]
      : previous.recentMarks.filter((mark) => mark.id !== payload.recordId);

  const registered = previous.session.registeredCount;
  const presentCount = payload.presentCount;
  return {
    ...previous,
    session: {
      ...previous.session,
      presentCount,
      absentCount: Math.max(0, registered - presentCount),
    },
    recentMarks,
  };
}

/**
 * Standard attendance live contract for admin session / projector / chip surfaces:
 * subscribe to session room, patch att-status on mark, announce name, soft-invalidate.
 */
export function useAttendanceSessionLive(
  sessionId: string | undefined,
  announcer?: Pick<AttendanceMarkAnnouncer, 'announceMark' | 'rememberMarkId'>,
  sessionName?: string,
) {
  const qc = useQueryClient();
  const { subscribeSession, unsubscribeSession } = useSocket();

  useEffect(() => {
    if (!sessionId) return;
    subscribeSession(sessionId);
    return () => unsubscribeSession(sessionId);
  }, [sessionId, subscribeSession, unsubscribeSession]);

  const softInvalidate = useCallback(
    (id: string) => {
      void qc.invalidateQueries({ queryKey: ['att-status', id] });
      void qc.invalidateQueries({ queryKey: ['att-status-roster', id] });
    },
    [qc],
  );

  const onMarked = useCallback(
    (payload: AttendanceMarkedPayload) => {
      if (!sessionId || payload.sessionId !== sessionId) return;

      qc.setQueriesData<AttendanceStatusResponse>(
        { queryKey: ['att-status', sessionId] as QueryKey },
        (previous) => patchStatusCache(previous, payload),
      );

      if (payload.status === 'present') {
        announcer?.announceMark({
          recordId: payload.recordId,
          studentName: payload.studentName,
          sessionName,
          toast: true,
        });
      } else {
        announcer?.rememberMarkId?.(payload.recordId);
      }

      softInvalidate(sessionId);
    },
    [announcer, qc, sessionId, sessionName, softInvalidate],
  );

  const onSessionChanged = useCallback(
    (payload: AttendanceSessionChangedPayload) => {
      if (payload.sessionId === sessionId) softInvalidate(sessionId);
    },
    [sessionId, softInvalidate],
  );

  const onQrRotated = useCallback(
    (payload: AttendanceQrRotatedPayload) => {
      if (payload.sessionId === sessionId) softInvalidate(sessionId);
    },
    [sessionId, softInvalidate],
  );

  useSocketEvent('attendance:marked', onMarked, Boolean(sessionId));
  useSocketEvent('attendance:session:changed', onSessionChanged, Boolean(sessionId));
  useSocketEvent('attendance:qr:rotated', onQrRotated, Boolean(sessionId));
}
