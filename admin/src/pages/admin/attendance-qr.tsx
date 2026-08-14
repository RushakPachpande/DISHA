import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { BrandMark } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

type SessionInfo = {
  name: string;
  date: string;
  active: boolean;
  presentCount: number;
  startsAt: string;
  endsAt: string;
  status: 'inactive' | 'active' | 'closed';
};

function statusVariant(status: SessionInfo['status']): 'success' | 'warning' | 'outline' {
  if (status === 'active') return 'success';
  if (status === 'inactive') return 'warning';
  return 'outline';
}

function statusLabel(status: SessionInfo['status']) {
  if (status === 'active') return 'Active';
  if (status === 'inactive') return 'Inactive';
  return 'Closed';
}

const QR_SCALE_MIN = 0.5;
const QR_SCALE_MAX = 2;
const QR_SCALE_STEP = 0.1;

function clampQrScale(value: number) {
  return Math.min(QR_SCALE_MAX, Math.max(QR_SCALE_MIN, Math.round(value * 10) / 10));
}

function QrZoomControls({
  scale,
  onChange,
  inverted = false,
}: {
  scale: number;
  onChange: (next: number) => void;
  inverted?: boolean;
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
      <Button type="button" variant={inverted ? 'outline' : 'ghost'} size="sm" onClick={() => onChange(1)}>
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

export function AttendanceQrPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [qr, setQr] = useState<string | null>(null);
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [present, setPresent] = useState(false);
  const [activating, setActivating] = useState(false);
  const [qrScale, setQrScale] = useState(1);

  const q = useQuery({
    queryKey: ['att-status', id],
    queryFn: () => api<{ session: SessionInfo }>(`/api/attendance/admin/${id}/status`),
    refetchInterval: (query) => (query.state.data?.session.active ? 2000 : false),
  });

  const session = q.data?.session;

  async function activate() {
    setActivating(true);
    try {
      const res = await api<{ qrDataUrl: string; deepLink?: string }>(
        `/api/attendance/admin/${id}/activate`,
        { method: 'POST' },
      );
      setQr(res.qrDataUrl);
      setDeepLink(res.deepLink ?? null);
      await qc.invalidateQueries({ queryKey: ['att-status', id] });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('QR activated — students can scan now');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Activate failed');
    } finally {
      setActivating(false);
    }
  }

  async function deactivate() {
    try {
      await api(`/api/attendance/admin/${id}/deactivate`, { method: 'POST' });
      setQr(null);
      setDeepLink(null);
      setDeactivateOpen(false);
      await qc.invalidateQueries({ queryKey: ['att-status', id] });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Session deactivated');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Deactivate failed');
    }
  }

  async function onDelete() {
    setDeleting(true);
    try {
      await api(`/api/attendance/admin/${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Attendance session deleted');
      setDeleteOpen(false);
      void navigate('/admin/attendance');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  if (present) {
    return (
      <div className="hero-mesh-dark fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden text-white">
        <header className="flex shrink-0 flex-col items-center gap-1 px-4 pt-3 pb-2">
          <BrandMark variant="header" inverted subtitle="PGDM Induction" className="md:flex-row md:gap-3" />
          <p className="font-display text-lg font-bold tracking-wide uppercase md:text-xl">
            {session?.name ?? 'Attendance'}
          </p>
          {session ? (
            <p className="text-xs text-white/70 md:text-sm">
              {format(new Date(session.startsAt), 'HH:mm')} – {format(new Date(session.endsAt), 'HH:mm')}
            </p>
          ) : null}
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2">
          {qr ? (
            <img
              src={qr}
              alt="Attendance QR"
              className="max-h-full max-w-full origin-center rounded-2xl bg-white p-3 object-contain"
              style={{ transform: `scale(${qrScale})` }}
            />
          ) : (
            <p className="text-center text-white/80">Activate to display a live QR.</p>
          )}
        </div>
        <footer className="flex shrink-0 flex-col items-center gap-2 px-4 pt-2 pb-4">
          <p className="text-sm md:text-base">Scan in the student app to mark attendance</p>
          <p className="flex items-center gap-2 text-sm text-white/70">
            <Spinner /> {session?.presentCount ?? 0} present
          </p>
          <QrZoomControls scale={qrScale} onChange={setQrScale} inverted />
          <Button variant="outline" onClick={() => setPresent(false)}>
            Exit present mode
          </Button>
        </footer>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <Button variant="ghost" size="sm" className="w-fit" asChild>
        <Link to="/admin/attendance">
          <ArrowLeft data-icon="inline-start" />
          Back to sessions
        </Link>
      </Button>

      <Card className={cn('w-full')}>
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardTitle>{session?.name ?? 'Attendance session'}</CardTitle>
              {session ? (
                <CardDescription>
                  {format(new Date(session.date), 'dd MMM yyyy')} ·{' '}
                  {format(new Date(session.startsAt), 'HH:mm')} – {format(new Date(session.endsAt), 'HH:mm')}
                </CardDescription>
              ) : null}
            </div>
            {session ? <Badge variant={statusVariant(session.status)}>{statusLabel(session.status)}</Badge> : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          <div className="w-full rounded-lg border bg-muted/30 p-4 text-center">
            <p className="text-3xl font-bold tabular-nums">{session?.presentCount ?? 0}</p>
            <p className="text-sm text-muted-foreground">students present</p>
          </div>

          {qr ? (
            <div className="flex w-full flex-col items-center gap-3">
              <div className="flex max-h-[min(60vh,28rem)] w-full items-center justify-center overflow-auto rounded-xl border bg-muted/20 p-3">
                <img
                  src={qr}
                  alt="Attendance QR"
                  className="max-h-[min(60vh,28rem)] max-w-full origin-center rounded-xl bg-white p-2 object-contain"
                  style={{ transform: `scale(${qrScale})` }}
                />
              </div>
              <QrZoomControls scale={qrScale} onChange={setQrScale} />
            </div>
          ) : (
            <div className="flex h-48 w-full max-w-xs items-center justify-center rounded-xl border border-dashed bg-muted/20 p-4 text-center text-sm text-muted-foreground">
              {session?.active
                ? 'Session is active. Activate again to display a fresh QR code.'
                : 'Activate to generate the attendance QR code.'}
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground">
            Students scan this code in the student app. The QR contains the session token only.
          </p>

          {deepLink && !deepLink.includes('localhost') && !deepLink.includes('127.0.0.1') ? (
            <p className="w-full rounded-lg border border-warning/30 bg-warning-muted/30 p-3 text-center text-sm text-warning-muted-foreground">
              On mobile, open the student app at{' '}
              <span className="font-mono font-medium">{deepLink}</span> (same WiFi) before scanning.
            </p>
          ) : null}

          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => void activate()} disabled={activating}>
              {activating ? <Spinner data-icon="inline-start" /> : null}
              {activating ? 'Activating…' : qr ? 'Refresh QR' : 'Activate QR'}
            </Button>
            <Button variant="outline" disabled={!qr} onClick={() => setPresent(true)}>
              Present mode
            </Button>
            <Button variant="warning" disabled={!session?.active} onClick={() => setDeactivateOpen(true)}>
              Deactivate
            </Button>
            <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 data-icon="inline-start" />
              Delete session
            </Button>
          </div>

          {!session?.active && qr ? (
            <p className="text-center text-xs text-muted-foreground">
              After a page refresh, re-activate to display the QR again. Present count is always loaded from the server.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title="Deactivate this session?"
        description="Students will no longer be able to mark attendance until you activate a new QR."
        confirmLabel="Deactivate"
        variant="warning"
        onConfirm={() => void deactivate()}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete attendance session?"
        description={
          session ? (
            <>
              Permanently delete <span className="font-medium">{session.name}</span>? This removes the session and
              all {session.presentCount} attendance record{session.presentCount === 1 ? '' : 's'}. This cannot be
              undone.
            </>
          ) : (
            'Permanently delete this session and all attendance records?'
          )
        }
        confirmLabel="Delete session"
        variant="destructive"
        loading={deleting}
        onConfirm={() => void onDelete()}
      />
    </div>
  );
}
