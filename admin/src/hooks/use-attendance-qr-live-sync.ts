import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import {
  clearAttendanceQrSession,
  getStoredAttendanceQr,
  setStoredAttendanceQr,
  type AttendanceSessionInfo,
} from '@/lib/attendance-qr-session';

export function useAttendanceQrLiveSync(
  sessionId: string | undefined,
  session: AttendanceSessionInfo | undefined,
) {
  const inflight = useRef(false);
  const active = session?.active;
  const qrGeneration = session?.qrGeneration;
  const sessionName = session?.name;

  useEffect(() => {
    if (!sessionId || active === undefined) return;
    if (!active) {
      if (getStoredAttendanceQr()?.sessionId === sessionId) clearAttendanceQrSession();
      return;
    }

    const stored = getStoredAttendanceQr();
    if (!stored || stored.sessionId !== sessionId) return;
    const gen = qrGeneration ?? 0;
    if ((stored.qrGeneration ?? 0) >= gen) return;
    if (inflight.current) return;

    inflight.current = true;
    void (async () => {
      try {
        const res = await api<{
          qrDataUrl: string;
          deepLink?: string;
          session?: { qrGeneration?: number; name?: string };
        }>(`/api/attendance/admin/${sessionId}/activate`, {
          method: 'POST',
          body: JSON.stringify({ rotate: false }),
        });
        setStoredAttendanceQr({
          sessionId,
          sessionName: res.session?.name ?? sessionName ?? 'Attendance',
          qrDataUrl: res.qrDataUrl,
          deepLink: res.deepLink ?? null,
          qrGeneration: res.session?.qrGeneration ?? gen,
        });
      } catch {
        /* next status poll retries */
      } finally {
        inflight.current = false;
      }
    })();
  }, [sessionId, active, qrGeneration, sessionName]);
}
