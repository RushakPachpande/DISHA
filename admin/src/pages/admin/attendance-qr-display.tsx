import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AttendanceQrPresentView } from '@/components/attendance-qr-present';
import { api, ApiError } from '@/lib/api';
import { useAttendanceMarkToasts } from '@/lib/attendance-mark-toasts';
import {
  attendanceStatusPath,
  clearAttendanceQrSession,
  getStoredAttendanceQr,
  setStoredAttendanceQr,
  useStoredAttendanceQr,
  type AttendanceStatusResponse,
} from '@/lib/attendance-qr-session';
import { useAttendanceQrLiveSync } from '@/hooks/use-attendance-qr-live-sync';
import { getProgramScopeSnapshot, useProgramScope } from '@/lib/program-scope';
import { isSocketConnected } from '@/lib/socket';
import { useSocket } from '@/components/socket-provider';

export function AttendanceQrDisplayPage() {
  const { id } = useParams();
  const stored = useStoredAttendanceQr();
  const { scopeReady } = useProgramScope();
  const { subscribeSession, unsubscribeSession } = useSocket();
  const [qrScale, setQrScale] = useState(1);
  const match = stored?.sessionId === id ? stored : null;

  useEffect(() => {
    if (!id) return;
    subscribeSession(id);
    return () => unsubscribeSession(id);
  }, [id, subscribeSession, unsubscribeSession]);

  const q = useQuery({
    queryKey: ['att-status', id, stored?.collegeId, stored?.courseId],
    queryFn: () =>
      api<AttendanceStatusResponse>(attendanceStatusPath(String(id)), {
        skipGlobalLoading: true,
      }),
    enabled: Boolean(id) && scopeReady,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data?.session.active ? (isSocketConnected() ? 15_000 : 2_000) : false,
    refetchIntervalInBackground: true,
  });

  const session = q.data?.session;
  const announcement = useAttendanceMarkToasts(id, session?.name, q.data?.recentMarks);
  useAttendanceQrLiveSync(id, session);
  const inactive = Boolean(session && !session.active);
  const missing = q.error instanceof ApiError && q.error.status === 404;

  useEffect(() => {
    if (!scopeReady || !id) return;
    const scope = getProgramScopeSnapshot();
    const current = getStoredAttendanceQr();
    if (!scope || !current || current.sessionId !== id) return;
    if (current.collegeId && current.courseId) return;
    setStoredAttendanceQr({
      ...current,
      collegeId: scope.collegeId,
      courseId: scope.courseId,
    });
  }, [scopeReady, id]);

  useEffect(() => {
    if (missing && id && getStoredAttendanceQr()?.sessionId === id) clearAttendanceQrSession();
  }, [missing, id]);

  useEffect(() => {
    if (inactive || missing) window.close();
  }, [inactive, missing]);

  return (
    <AttendanceQrPresentView
      session={session}
      qr={match?.qrDataUrl ?? null}
      qrScale={qrScale}
      onScaleChange={setQrScale}
      announcement={announcement}
      emptyLabel="Waiting for a live QR… If another admin rotates the code, this screen refreshes automatically."
      footer={
        <p className="max-w-md text-center text-xs text-muted-foreground">
          Keep this window on the second screen. Rotate or deactivate from any admin device updates
          this display automatically. Closing it does not deactivate the session.
        </p>
      }
    />
  );
}
