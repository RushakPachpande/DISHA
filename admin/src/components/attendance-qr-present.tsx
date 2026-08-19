import type { ReactNode } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { BrandMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { formatDisplayTimeRange } from '@/lib/format-datetime';
import type { AttendanceSessionInfo } from '@/lib/attendance-qr-session';

export const QR_SCALE_MIN = 0.5;
export const QR_SCALE_MAX = 2;
export const QR_SCALE_STEP = 0.1;

export function clampQrScale(value: number) {
  return Math.min(QR_SCALE_MAX, Math.max(QR_SCALE_MIN, Math.round(value * 10) / 10));
}

export function QrZoomControls({
  scale,
  onChange,
}: {
  scale: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={scale <= QR_SCALE_MIN}
        onClick={() => onChange(clampQrScale(scale - QR_SCALE_STEP))}
      >
        <ZoomOut data-icon="inline-start" />
        Zoom out
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange(1)}>
        {Math.round(scale * 100)}%
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={scale >= QR_SCALE_MAX}
        onClick={() => onChange(clampQrScale(scale + QR_SCALE_STEP))}
      >
        <ZoomIn data-icon="inline-start" />
        Zoom in
      </Button>
    </div>
  );
}

export function AttendanceQrPresentView({
  session,
  qr,
  qrScale,
  onScaleChange,
  footer,
  emptyLabel = 'Activate to display a live QR.',
  announcement,
}: {
  session?: Pick<AttendanceSessionInfo, 'name' | 'startsAt' | 'endsAt' | 'presentCount'> | null;
  qr: string | null;
  qrScale: number;
  onScaleChange: (next: number) => void;
  footer?: ReactNode;
  emptyLabel?: string;
  announcement?: string | null;
}) {
  return (
    <div className="hero-mesh fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden text-foreground">
      <header className="flex shrink-0 flex-col items-center px-4 pt-4 pb-3">
        <BrandMark variant="header" subtitle="DISHA" className="md:flex-row md:gap-3" />
        <div className="mt-4 flex w-full max-w-md flex-col items-center gap-1.5 border-t border-border/70 pt-4">
          <p className="font-display text-center text-xl font-bold tracking-wide text-foreground uppercase md:text-2xl">
            {session?.name ?? 'Attendance'}
          </p>
          {session ? (
            <p className="text-sm text-muted-foreground tabular-nums">
              {formatDisplayTimeRange(session.startsAt, session.endsAt)}
            </p>
          ) : null}
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-2">
        {announcement ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4">
            <div className="max-w-lg rounded-2xl border border-brand-green/40 bg-card/95 px-6 py-4 text-center shadow-elevated">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Just marked</p>
              <p className="font-display mt-1 text-2xl font-bold md:text-3xl">{announcement}</p>
            </div>
          </div>
        ) : null}
        {qr ? (
          <img
            src={qr}
            alt="Attendance QR"
            className="max-h-full max-w-full origin-center rounded-2xl bg-white p-3 object-contain shadow-elevated"
            style={{ transform: `scale(${qrScale})` }}
          />
        ) : (
          <p className="text-center text-muted-foreground">{emptyLabel}</p>
        )}
      </div>
      <footer className="flex shrink-0 flex-col items-center gap-2 px-4 pt-2 pb-4">
        <p className="text-sm text-foreground md:text-base">Scan in the student portal to mark attendance</p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner /> {session?.presentCount ?? 0} present
        </p>
        <QrZoomControls scale={qrScale} onChange={onScaleChange} />
        {footer}
      </footer>
    </div>
  );
}
