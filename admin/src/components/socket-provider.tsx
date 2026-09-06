import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/use-auth';
import { SocketContext } from '@/hooks/use-socket';
import { applySocketInvalidation } from '@/lib/socket-invalidation';
import {
  connectSocket,
  disconnectSocket,
  isSocketConnected,
  subscribeSession,
  unsubscribeSession,
  type NotificationNewPayload,
  type SessionKickPayload,
} from '@/lib/socket';

export function SocketProvider({ children }: { children: ReactNode }) {
  const { token, ready, logout } = useAuth();

  useEffect(() => {
    if (!ready) return;
    if (!token) {
      disconnectSocket();
      return;
    }

    const socket = connectSocket();
    if (!socket) return;

    const onInvalidate = (payload: Parameters<typeof applySocketInvalidation>[0]) => {
      applySocketInvalidation(payload);
    };
    const onKick = (payload: SessionKickPayload) => {
      toast.error(
        payload.reason === 'password_changed'
          ? 'Password changed. Please sign in again.'
          : 'Session ended.',
      );
      void logout();
    };
    const onNotification = (payload: NotificationNewPayload) => {
      toast.message(payload.title, { description: payload.body });
    };

    socket.on('invalidate', onInvalidate);
    socket.on('session:kick', onKick);
    socket.on('notification:new', onNotification);
    socket.on('attendance:session:changed', () => {
      applySocketInvalidation({ tags: ['attendance', 'dashboard'] });
    });
    socket.on('attendance:marked', () => {
      applySocketInvalidation({ tags: ['attendance', 'dashboard'] });
    });
    socket.on('attendance:qr:rotated', () => {
      applySocketInvalidation({ tags: ['attendance'] });
    });
    socket.on('leaderboard:updated', () => {
      applySocketInvalidation({ tags: ['leaderboards', 'dashboard'] });
    });
    socket.on('quiz:changed', () => {
      applySocketInvalidation({ tags: ['quizzes', 'dashboard'] });
    });
    socket.on('attempt:finalized', () => {
      applySocketInvalidation({ tags: ['attempts', 'quizzes', 'assessments', 'dashboard'] });
    });
    socket.on('reflection:graded', () => {
      applySocketInvalidation({ tags: ['reflections', 'dashboard'] });
    });

    return () => {
      socket.off('invalidate', onInvalidate);
      socket.off('session:kick', onKick);
      socket.off('notification:new', onNotification);
      socket.off('attendance:session:changed');
      socket.off('attendance:marked');
      socket.off('attendance:qr:rotated');
      socket.off('leaderboard:updated');
      socket.off('quiz:changed');
      socket.off('attempt:finalized');
      socket.off('reflection:graded');
    };
  }, [token, ready, logout]);

  useEffect(() => {
    if (!token) disconnectSocket();
  }, [token]);

  const subscribe = useCallback((sessionId: string) => {
    subscribeSession(sessionId);
  }, []);
  const unsubscribe = useCallback((sessionId: string) => {
    unsubscribeSession(sessionId);
  }, []);

  const value = useMemo(
    () => ({
      connected: isSocketConnected(),
      subscribeSession: subscribe,
      unsubscribeSession: unsubscribe,
    }),
    [subscribe, unsubscribe],
  );

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>;
}
