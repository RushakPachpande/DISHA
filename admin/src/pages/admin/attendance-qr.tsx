import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AttendanceMarksDialog } from '@/components/attendance-marks-dialog';
import { AttendanceQrPresentView, QrZoomControls } from '@/components/attendance-qr-present';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api, ApiError } from '@/lib/api';
import {
  clearAttendanceQrSession,
  getStoredAttendanceQr,
  openAttendanceDisplayWindow,
  setStoredAttendanceQr,
  useStoredAttendanceQr,
  type AttendanceStatusResponse,
} from '@/lib/attendance-qr-session';
import {
  canExportSession,
  downloadSessionExport,
  EXPORT_DISABLED_HINT,
  sessionExportFilename,
} from '@/lib/session-export';
import { formatDisplayDate, formatDisplayTimeRange } from '@/lib/format-datetime';
import { cn } from '@/lib/utils';

function rememberAndToastMarks(
  seenIds: Set<string>,
  baselined: { current: boolean },
  sessionName: string,
  marks: AttendanceStatusResponse['recentMarks'],
) {
  if (!baselined.current) {
    for (const mark of marks) seenIds.add(mark.id);
    baselined.current = true;
    return;
  }
  for (const mark of marks) {
    if (seenIds.has(mark.id)) continue;
    seenIds.add(mark.id);
    toast.success(`${mark.studentName} just marked attendance in ${sessionName}`);
  }
}

function useAttendanceMarkToasts(
  sessionId: string | undefined,
  sessionName: string | undefined,
  marks: AttendanceStatusResponse['recentMarks'] | undefined,
) {
  const seenIds = useRef(new Set<string>());
  const baselined = useRef(false);

  useEffect(() => {
    seenIds.current = new Set();
    baselined.current = false;
  }, [sessionId]);

  useEffect(() => {
    if (!marks || !sessionName) return;
    rememberAndToastMarks(seenIds.current, baselined, sessionName, marks);
  }, [marks, sessionName]);
}

function statusVariant(status: AttendanceStatusResponse['session']['status']): 'success' | 'warning' | 'outline' {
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
  const stored = useStoredAttendanceQr();
  const initial = storedQrForSession(id);
  const [qr, setQr] = useState<string | null>(initial?.qrDataUrl ?? null);
  const [deepLink, setDeepLink] = useState<string | null>(initial?.deepLink ?? null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [present, setPresent] = useState(false);
  const [activating, setActivating] = useState(false);
  const [qrScale, setQrScale] = useState(1);
  const [marksOpen, setMarksOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  const q = useQuery({
    queryKey: ['att-status', id],
    queryFn: () => api<AttendanceStatusResponse>(`/api/attendance/admin/${id}/status`),
    refetchInterval: (query) => (query.state.data?.session.active ? 2000 : false),
  });

  const session = q.data?.session;
  useAttendanceMarkToasts(id, session?.name, q.data?.recentMarks);

  useEffect(() => {
    if (!id) return;
    const current = storedQrForSession(id);
    setQr(current?.qrDataUrl ?? null);
    setDeepLink(current?.deepLink ?? null);
  }, [id, stored]);

  useEffect(() => {
    if (!id || activating || !session || session.active) return;
    if (getStoredAttendanceQr()?.sessionId === id) clearAttendanceQrSession();
  }, [id, activating, session?.active]);

  async function activate() {
    if (!id) return;
    setActivating(true);
    try {
      const res = await api<{ qrDataUrl: string; deepLink?: string }>(
        `/api/attendance/admin/${id}/activate`,
        { method: 'POST' },
      );
      await qc.invalidateQueries({ queryKey: ['att-status', id] });
      await qc.invalidateQueries({ queryKey: ['att-admin'] });
      setStoredAttendanceQr({
        sessionId: id,
        sessionName: session?.name ?? 'Attendance',
        qrDataUrl: res.qrDataUrl,
        deepLink: res.deepLink ?? null,
      });
      setQr(res.qrDataUrl);
      setDeepLink(res.deepLink ?? null);
      toast.success(qr ? 'QR refreshed — previous code is no longer valid' : 'QR activated — students can scan now');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Activate failed');
    } finally {
      setActivating(false);
    }
  }

  async function deactivate() {
    try {
      await api(`/api/attendance/admin/${id}/deactivate`, { method: 'POST' });
      clearAttendanceQrSession();
      setQr(null);
      setDeepLink(null);
      setPresent(false);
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
                  {formatDisplayDate(session.date)} ·{' '}
                  {formatDisplayTimeRange(session.startsAt, session.endsAt)}
                </CardDescription>
              ) : null}
            </div>
            {session ? <Badge variant={statusVariant(session.status)}>{statusLabel(session.status)}</Badge> : null}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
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
                ? 'Session is already active. Refresh QR to show it here — that issues a new code and invalidates any QR already on another screen.'
                : 'Activate to generate the attendance QR code.'}
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground">
            Students scan this code in the student app. Present mode opens a window you can keep on a second screen
            while you work in the admin panel. The QR stays the same until you refresh it or deactivate the session.
          </p>

          {import.meta.env.DEV &&
          deepLink &&
          !deepLink.includes('localhost') &&
          !deepLink.includes('127.0.0.1') ? (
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
            <Button variant="outline" disabled={!qr} onClick={onPresentMode}>
              Present mode
            </Button>
            <Button variant="warning" disabled={!session?.active} onClick={() => setDeactivateOpen(true)}>
              Deactivate
            </Button>
            {session && canExportSession(session) ? (
              <>
                <Button
                  variant="outline"
                  disabled={exporting !== null}
                  onClick={() => void exportSession('xlsx')}
                >
                  {exporting === 'xlsx' ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
                  Excel
                </Button>
                <Button
                  variant="outline"
                  disabled={exporting !== null}
                  onClick={() => void exportSession('csv')}
                >
                  {exporting === 'csv' ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
                  CSV
                </Button>
              </>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex flex-wrap justify-center gap-2">
                    <Button variant="outline" disabled>
                      <Download data-icon="inline-start" />
                      Excel
                    </Button>
                    <Button variant="outline" disabled>
                      <Download data-icon="inline-start" />
                      CSV
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{EXPORT_DISABLED_HINT}</TooltipContent>
              </Tooltip>
            )}
            <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 data-icon="inline-start" />
              Delete session
            </Button>
          </div>
        </CardContent>
      </Card>

      <AttendanceMarksDialog
        open={marksOpen}
        onOpenChange={setMarksOpen}
        sessionId={id}
        sessionName={session?.name ?? 'this session'}
        marks={q.data?.recentMarks ?? []}
        absentStudents={q.data?.absentStudents ?? []}
        registeredCount={registeredCount}
        presentCount={presentCount}
        absentCount={absentCount}
      />
      <ConfirmDialog
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title="Deactivate this session?"
        description="Students will no longer be able to mark attendance until you activate a new QR. The display window will close."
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
              all {session.presentCount} present record{session.presentCount === 1 ? '' : 's'} for it. Reports and
              Excel/CSV exports will no longer include these records. This cannot be undone.
            </>
          ) : (
            'Permanently delete this session and all of its attendance records? Reports will no longer include them. This cannot be undone.'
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
