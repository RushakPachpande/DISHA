import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import {
  clearAttendanceQrSession,
  getStoredAttendanceQr,
  setStoredAttendanceQr,
  type AttendanceSessionInfo,
} from '@/lib/attendance-qr-session';
import { getProgramScopeSnapshot } from '@/lib/program-scope-utils';

/**
 * Keeps every admin/projector screen that already shows this session's QR in sync:
 * - rotate (qrGeneration bump) → fetch a fresh display QR automatically
 * - deactivate → clear stored QR (and close projector via callers)
 */
export function useAttendanceQrLiveSync(
  sessionId: string | undefined,
  session: AttendanceSessionInfo | undefined,
) {
  const inflight = useRef(false);
  const lastSyncedGen = useRef<number | null>(null);
  const active = session?.active;
  const qrGeneration = session?.qrGeneration;
  const sessionName = session?.name;

  useEffect(() => {
    lastSyncedGen.current = null;
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId || active === undefined) return;

    if (!active) {
      if (getStoredAttendanceQr()?.sessionId === sessionId) clearAttendanceQrSession();
      lastSyncedGen.current = null;
      return;
    }

    const stored = getStoredAttendanceQr();
    if (!stored || stored.sessionId !== sessionId) return;

    const gen = qrGeneration ?? 0;
    if ((stored.qrGeneration ?? 0) >= gen) {
      lastSyncedGen.current = gen;
      return;
    }
    if (lastSyncedGen.current === gen) return;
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
        const nextGen = res.session?.qrGeneration ?? gen;
        lastSyncedGen.current = nextGen;
        const scope = getProgramScopeSnapshot();
        setStoredAttendanceQr({
          sessionId,
          sessionName: res.session?.name ?? sessionName ?? 'Attendance',
          qrDataUrl: res.qrDataUrl,
          deepLink: res.deepLink ?? null,
          qrGeneration: nextGen,
          collegeId: scope?.collegeId ?? stored.collegeId,
          courseId: scope?.courseId ?? stored.courseId,
        });
      } catch {
        /* next status poll retries */
      } finally {
        inflight.current = false;
      }
    })();
  }, [sessionId, active, qrGeneration, sessionName]);
}
