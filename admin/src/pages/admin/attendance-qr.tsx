import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AttendanceMarksDialog } from '@/components/attendance-marks-dialog';
import { AttendanceQrPresentView, QrZoomControls } from '@/components/attendance-qr-present';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DeleteUserDialog } from '@/components/delete-user-dialog';
import { PageHeader } from '@/components/page-header';
import { useSocket } from '@/components/socket-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api, ApiError } from '@/lib/api';
import { useAttendanceMarkToasts } from '@/lib/attendance-mark-toasts';
import {
  attendanceStatusPath,
  clearAttendanceQrSession,
  getStoredAttendanceQr,
  openAttendanceDisplayWindow,
  setStoredAttendanceQr,
  useStoredAttendanceQr,
  type AttendanceStatusResponse,
} from '@/lib/attendance-qr-session';
import { useAttendanceQrLiveSync } from '@/hooks/use-attendance-qr-live-sync';
import { getProgramScopeSnapshot } from '@/lib/program-scope';
import {
  canExportSession,
  downloadSessionExport,
  EXPORT_DISABLED_HINT,
  sessionExportFilename,
} from '@/lib/session-export';
import { formatDisplayDate, formatDisplayTimeRange } from '@/lib/format-datetime';
import { isSocketConnected, useSocketEvent } from '@/lib/socket';

function statusVariant(
  status: AttendanceStatusResponse['session']['status'],
): 'success' | 'warning' | 'outline' {
  if (status === 'active') return 'success';
  if (status === 'inactive') return 'warning';
  return 'outline';
}

function statusLabel(status: AttendanceStatusResponse['session']['status']) {
  if (status === 'active') return 'Active';
  if (status === 'inactive') return 'Inactive';
  return 'Closed';
}

function storedQrForSession(sessionId: string | undefined) {
  if (!sessionId) return null;
  const stored = getStoredAttendanceQr();
  return stored?.sessionId === sessionId ? stored : null;
}

export function AttendanceQrPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { subscribeSession, unsubscribeSession } = useSocket();
  const stored = useStoredAttendanceQr();
  const initial = storedQrForSession(id);
  const [qr, setQr] = useState<string | null>(initial?.qrDataUrl ?? null);
  const [deepLink, setDeepLink] = useState<string | null>(initial?.deepLink ?? null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [present, setPresent] = useState(false);
  const [activating, setActivating] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [qrScale, setQrScale] = useState(1);
  const [marksOpen, setMarksOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  const livePollMs = () => (isSocketConnected() ? 15_000 : 2_000);

  const q = useQuery({
    queryKey: ['att-status', id],
    queryFn: () =>
      api<AttendanceStatusResponse>(attendanceStatusPath(String(id)), {
        skipGlobalLoading: true,
      }),
    enabled: Boolean(id),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.session.active ? livePollMs() : false),
    refetchIntervalInBackground: true,
  });

  const session = q.data?.session;
  const isCheckIn = session?.markMode === 'check_in';
  const announcement = useAttendanceMarkToasts(id, session?.name, q.data?.recentMarks);
  useAttendanceQrLiveSync(id, isCheckIn ? undefined : session);

  useEffect(() => {
    if (!id) return;
    subscribeSession(id);
    return () => unsubscribeSession(id);
  }, [id, subscribeSession, unsubscribeSession]);

  useSocketEvent(
    'attendance:marked',
    useCallback(
      (payload) => {
        if (payload.sessionId === id) {
          void qc.invalidateQueries({ queryKey: ['att-status', id] });
        }
      },
      [id, qc],
    ),
    Boolean(id),
  );

  useSocketEvent(
    'attendance:qr:rotated',
    useCallback(
      (payload) => {
        if (payload.sessionId === id) {
          void qc.invalidateQueries({ queryKey: ['att-status', id] });
        }
      },
      [id, qc],
    ),
    Boolean(id),
  );

  const rosterQ = useQuery({
    queryKey: ['att-status-roster', id],
    queryFn: () =>
      api<AttendanceStatusResponse>(attendanceStatusPath(String(id), true), {
        skipGlobalLoading: true,
      }),
    enabled: marksOpen && Boolean(id),
    refetchInterval: (query) =>
      marksOpen && query.state.data?.session.active ? livePollMs() : false,
    refetchIntervalInBackground: true,
  });

  useEffect(() => {
    if (!id) return;
    const current = storedQrForSession(id);
    setQr(current?.qrDataUrl ?? null);
    setDeepLink(current?.deepLink ?? null);
  }, [id, stored]);

  useEffect(() => {
    if (session && !session.active) setPresent(false);
  }, [session?.active]);

  async function storeIssuedQr(qrDataUrl: string, deepLink: string | null, qrGeneration: number) {
    if (!id) return;
    const scope = getProgramScopeSnapshot();
    setStoredAttendanceQr({
      sessionId: id,
      sessionName: session?.name ?? 'Attendance',
      qrDataUrl,
      deepLink,
      qrGeneration,
      collegeId: scope?.collegeId,
      courseId: scope?.courseId,
    });
    setQr(qrDataUrl);
    setDeepLink(deepLink);
  }

  async function issueQr(rotate: boolean) {
    if (!id) return;
    const res = await api<{
      qrDataUrl: string;
      deepLink?: string;
      session?: { qrGeneration?: number };
    }>(`/api/attendance/admin/${id}/activate`, {
      method: 'POST',
      body: JSON.stringify({ rotate }),
    });
    await qc.invalidateQueries({ queryKey: ['att-status', id] });
    await qc.invalidateQueries({ queryKey: ['att-status-roster', id] });
    await qc.invalidateQueries({ queryKey: ['att-admin'] });
    await storeIssuedQr(res.qrDataUrl, res.deepLink ?? null, res.session?.qrGeneration ?? 0);
  }

  async function activate() {
    if (!id) return;
    setActivating(true);
    try {
      if (session?.markMode === 'check_in') {
        await api(`/api/attendance/admin/${id}/activate`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        await qc.invalidateQueries({ queryKey: ['att-status', id] });
        await qc.invalidateQueries({ queryKey: ['att-admin'] });
        toast.success(
          session.active
            ? 'Check-in session is live'
            : 'Location check-in activated — students can check in now',
        );
        return;
      }
      const alreadyLive = Boolean(session?.active);
      await issueQr(false);
      toast.success(
        alreadyLive
          ? 'QR ready on this device — other screens stay valid'
          : 'QR activated — students can scan now',
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Activate failed');
    } finally {
      setActivating(false);
    }
  }

  async function rotateAll() {
    if (!id) return;
    setRotating(true);
    try {
      await issueQr(true);
      setRotateOpen(false);
      toast.success(
        'All QRs rotated — other admin screens and the projector refresh automatically',
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Rotate failed');
    } finally {
      setRotating(false);
    }
  }

  async function deactivate() {
    if (!id) return;
    setDeactivating(true);
    try {
      await api(`/api/attendance/admin/${id}/deactivate`, { method: 'POST' });
      clearAttendanceQrSession();
      setQr(null);
      setDeepLink(null);
      setPresent(false);
      setDeactivateOpen(false);
      await qc.invalidateQueries({ queryKey: ['att-status', id] });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      toast.success('Session deactivated on every admin device');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Deactivate failed');
    } finally {
      setDeactivating(false);
    }
  }

  async function onDelete(password: string) {
    if (!id) return;
    setDeleting(true);
    try {
      await api(`/api/attendance/admin/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      if (getStoredAttendanceQr()?.sessionId === id) clearAttendanceQrSession();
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

  async function exportSession(format: 'xlsx' | 'csv') {
    if (!id || !session) return;
    setExporting(format);
    try {
      await downloadSessionExport(id, sessionExportFilename(session), format);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export attendance');
    } finally {
      setExporting(null);
    }
  }

  function onPresentMode() {
    if (!id || !qr) return;
    const popup = openAttendanceDisplayWindow(id);
    if (popup) return;
    setPresent(true);
  }

  if (present) {
    return (
      <AttendanceQrPresentView
        session={session}
        qr={qr}
        qrScale={qrScale}
        onScaleChange={setQrScale}
        announcement={announcement}
        footer={
          <Button variant="outline" onClick={() => setPresent(false)}>
            Exit present mode
          </Button>
        }
      />
    );
  }

  const registeredCount = session?.registeredCount ?? 0;
  const presentCount = session?.presentCount ?? 0;
  const absentCount = session?.absentCount ?? 0;

  const exportEnabled = Boolean(session && canExportSession(session));
  const exportButtons = (
    <>
      <Button
        variant="outline"
        disabled={!exportEnabled || exporting !== null}
        onClick={() => void exportSession('xlsx')}
      >
        {exporting === 'xlsx' ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Download data-icon="inline-start" />
        )}
        Excel
      </Button>
      <Button
        variant="outline"
        disabled={!exportEnabled || exporting !== null}
        onClick={() => void exportSession('csv')}
      >
        {exporting === 'csv' ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <Download data-icon="inline-start" />
        )}
        CSV
      </Button>
    </>
  );

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <Button variant="ghost" size="sm" className="w-fit" asChild>
        <Link to="/admin/attendance">
          <ArrowLeft data-icon="inline-start" />
          Back to sessions
        </Link>
      </Button>

      <PageHeader
        title={session?.name ?? 'Attendance session'}
        description={
          session
            ? `${formatDisplayDate(session.date)} · ${formatDisplayTimeRange(session.startsAt, session.endsAt)}`
            : undefined
        }
        titleAddon={
          session ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant(session.status)}>{statusLabel(session.status)}</Badge>
              <Badge variant="outline">{session.markMode === 'check_in' ? 'Check-in' : 'QR'}</Badge>
            </div>
          ) : null
        }
        actions={
          exportEnabled ? (
            <div className="flex flex-wrap gap-2">{exportButtons}</div>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex flex-wrap gap-2">{exportButtons}</span>
              </TooltipTrigger>
              <TooltipContent>{EXPORT_DISABLED_HINT}</TooltipContent>
            </Tooltip>
          )
        }
      />

      <Card className="w-full">
        <CardContent className="flex flex-col items-center gap-4 pt-4">
          <button
            type="button"
            className="grid w-full grid-cols-3 gap-2 rounded-xl border bg-muted/20 p-2 text-center transition-colors hover:bg-muted/40"
            onClick={() => setMarksOpen(true)}
          >
            <span className="rounded-lg px-2 py-2">
              <span className="block text-2xl font-bold tabular-nums">{registeredCount}</span>
              <span className="text-xs text-muted-foreground">Total</span>
            </span>
            <span className="rounded-lg bg-brand-green/10 px-2 py-2">
              <span className="block text-2xl font-bold tabular-nums">{presentCount}</span>
              <span className="text-xs text-muted-foreground">Present</span>
            </span>
            <span className="rounded-lg bg-warning-muted/50 px-2 py-2">
              <span className="block text-2xl font-bold tabular-nums">{absentCount}</span>
              <span className="text-xs text-muted-foreground">Absent</span>
            </span>
          </button>

          {isCheckIn ? (
            <div className="flex h-48 w-full max-w-xs items-center justify-center rounded-xl border border-dashed bg-muted/20 p-4 text-center text-sm text-muted-foreground">
              {session?.active
                ? 'Location check-in is live. Students mark attendance from the app using campus geofence — no QR.'
                : 'Activate to open location check-in for students at the venue.'}
            </div>
          ) : qr ? (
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
                ? 'Session is already live. Show QR on this device — the hall code stays valid.'
                : 'Activate to generate the attendance QR code.'}
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground">
            {isCheckIn
              ? 'Students use Check in in the student app within the campus geofence during the session window. Admin present/absent override still works anytime.'
              : 'Students scan this code in the student app. Volunteers can open the same live session on another device and tap Show QR without replacing the hall code. Rotate all QRs or deactivate updates the projector and other same-course admin screens automatically.'}
          </p>

          {import.meta.env.DEV &&
          !isCheckIn &&
          deepLink &&
          !deepLink.includes('localhost') &&
          !deepLink.includes('127.0.0.1') ? (
            <p className="w-full rounded-lg border border-warning/30 bg-warning-muted/30 p-3 text-center text-sm text-warning-muted-foreground">
              On mobile, open the student app at{' '}
              <span className="font-mono font-medium">{deepLink}</span> (same WiFi) before scanning.
            </p>
          ) : null}

          <div className="flex w-full flex-wrap justify-center gap-2">
            <Button onClick={() => void activate()} disabled={activating}>
              {activating ? <Spinner data-icon="inline-start" /> : null}
              {activating
                ? session?.active
                  ? isCheckIn
                    ? 'Refreshing…'
                    : 'Showing…'
                  : 'Activating…'
                : session?.active
                  ? isCheckIn
                    ? 'Keep live'
                    : 'Show QR'
                  : isCheckIn
                    ? 'Activate check-in'
                    : 'Activate QR'}
            </Button>
            {!isCheckIn ? (
              <>
                <Button variant="outline" disabled={!qr} onClick={onPresentMode}>
                  Present mode
                </Button>
                <Button
                  variant="outline"
                  disabled={!session?.active || rotating}
                  onClick={() => setRotateOpen(true)}
                >
                  Rotate all QRs
                </Button>
              </>
            ) : null}
          </div>

          <Button
            variant="warning"
            className="w-full"
            disabled={!session?.active || deactivating}
            onClick={() => setDeactivateOpen(true)}
          >
            Deactivate session
          </Button>
        </CardContent>
      </Card>

      <div className="flex flex-col items-start gap-2 border-t pt-4">
        <p className="text-xs text-muted-foreground">
          Permanently remove this session and its attendance records. This cannot be undone.
        </p>
        <Button
          variant="outline"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 data-icon="inline-start" />
          Delete session
        </Button>
      </div>

      <AttendanceMarksDialog
        open={marksOpen}
        onOpenChange={setMarksOpen}
        sessionId={id}
        sessionName={session?.name ?? 'this session'}
        marks={rosterQ.data?.recentMarks ?? q.data?.recentMarks ?? []}
        absentStudents={rosterQ.data?.absentStudents ?? []}
        registeredCount={rosterQ.data?.session.registeredCount ?? registeredCount}
        presentCount={rosterQ.data?.session.presentCount ?? presentCount}
        absentCount={rosterQ.data?.session.absentCount ?? absentCount}
      />
      <ConfirmDialog
        open={deactivateOpen}
        onOpenChange={(open) => {
          if (!deactivating) setDeactivateOpen(open);
        }}
        title="Deactivate this session?"
        description="This closes attendance for every QR — the projector and any volunteer phones refresh automatically and students cannot mark until an admin activates again. Existing marks are kept."
        confirmLabel="Deactivate session"
        variant="warning"
        loading={deactivating}
        onConfirm={() => void deactivate()}
      />
      <ConfirmDialog
        open={rotateOpen}
        onOpenChange={(open) => {
          if (!rotating) setRotateOpen(open);
        }}
        title="Rotate every attendance QR?"
        description="This invalidates every QR currently shown, including the projector. Other admin devices and projector screens refresh to the new code automatically within a couple of seconds."
        confirmLabel="Rotate all QRs"
        variant="destructive"
        loading={rotating}
        onConfirm={() => void rotateAll()}
      />
      <DeleteUserDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteOpen(false);
        }}
        kind="attendance"
        name={session?.name ?? 'this session'}
        loading={deleting}
        onConfirm={(password) => void onDelete(password)}
      />
    </div>
  );
}
