import { createContext, useContext } from 'react';

type SocketContextValue = {
  connected: boolean;
  subscribeSession: (sessionId: string) => void;
  unsubscribeSession: (sessionId: string) => void;
};

export const SocketContext = createContext<SocketContextValue | null>(null);

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
}
