import { useEffect } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAttendanceQrLiveSync } from '@/hooks/use-attendance-qr-live-sync';
import { api, ApiError } from '@/lib/api';
import {
  clearAttendanceQrSession,
  openAttendanceDisplayWindow,
  useStoredAttendanceQr,
  type AttendanceStatusResponse,
} from '@/lib/attendance-qr-session';
import { cn } from '@/lib/utils';
import { isSocketConnected } from '@/lib/socket';

export function LiveAttendanceQrChip({ className }: { className?: string }) {
  const stored = useStoredAttendanceQr();
  const sessionId = stored?.sessionId;
  const q = useQuery({
    queryKey: ['att-status', sessionId],
    queryFn: () =>
      api<AttendanceStatusResponse>(`/api/attendance/admin/${sessionId}/status`, {
        skipGlobalLoading: true,
      }),
    enabled: Boolean(sessionId),
    refetchInterval: () => (isSocketConnected() ? 15_000 : 2_000),
  });

  const session = q.data?.session;
  useAttendanceQrLiveSync(sessionId, session);

  const inactive = Boolean(session && !session.active);
  const missing = q.error instanceof ApiError && q.error.status === 404;

  useEffect(() => {
    if (sessionId && (inactive || missing)) clearAttendanceQrSession();
  }, [sessionId, inactive, missing]);

  if (!stored || inactive || missing) return null;

  const presentCount = session?.presentCount ?? 0;
  const name = session?.name || stored.sessionName || 'Attendance';

  return (
    <div
      className={cn(
        'flex min-w-0 max-w-[min(100%,28rem)] items-center gap-1.5 rounded-full border border-brand-green/40 bg-brand-green/10 py-1 pr-1 pl-2',
        className,
      )}
    >
      <QrCode className="size-3.5 shrink-0 text-brand-green" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium leading-tight">{name}</p>
        <p className="text-[11px] leading-tight text-muted-foreground tabular-nums">
          {presentCount} present
        </p>
      </div>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => openAttendanceDisplayWindow(stored.sessionId)}
      >
        <ExternalLink data-icon="inline-start" />
        Open
      </Button>
      <Button type="button" size="xs" variant="ghost" asChild>
        <Link to={`/admin/attendance/${stored.sessionId}`}>Session</Link>
      </Button>
    </div>
  );
}
