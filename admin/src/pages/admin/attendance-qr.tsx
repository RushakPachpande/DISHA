import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { BrandMark } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { api, ApiError } from '@/lib/api';
import {
  canExportSession,
  downloadSessionExport,
  EXPORT_DISABLED_HINT,
  sessionExportFilename,
} from '@/lib/session-export';
import { formatDisplayDate, formatDisplayTime, formatDisplayTimeRange } from '@/lib/format-datetime';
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

interface RecentMark {
  id: string;
  studentName: string;
  scannedAt: string;
}

function rememberAndToastMarks(
  seenIds: Set<string>,
  baselined: { current: boolean },
  sessionName: string,
  marks: RecentMark[],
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
  marks: RecentMark[] | undefined,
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

function formatMarkTime(scannedAt: string) {
  return formatDisplayTime(scannedAt);
}

function PresentMarksList({
  marks,
  onDeleteMark,
}: {
  marks: RecentMark[];
  onDeleteMark?: (mark: RecentMark) => void;
}) {
  if (marks.length === 0) {
    return (
      <Empty className="border-0 p-6 md:p-6">
        <EmptyHeader>
          <EmptyTitle>No one present yet</EmptyTitle>
          <EmptyDescription>Students who scan the QR will appear here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul className="flex max-h-[min(60vh,24rem)] flex-col gap-1 overflow-y-auto">
      {marks.map((mark) => (
        <li key={mark.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm">
          <span className="min-w-0 truncate font-medium">{mark.studentName}</span>
          <span className="flex shrink-0 items-center gap-1">
            <span className="tabular-nums text-muted-foreground">{formatMarkTime(mark.scannedAt)}</span>
            {onDeleteMark ? (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                aria-label={`Clear attendance for ${mark.studentName}`}
                onClick={() => onDeleteMark(mark)}
              >
                <Trash2 />
              </Button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PresentMarksDialog({
  open,
  onOpenChange,
  sessionId,
  sessionName,
  marks,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string | undefined;
  sessionName: string;
  marks: RecentMark[];
}) {
  const qc = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<RecentMark | null>(null);
  const [clearing, setClearing] = useState(false);
  const canClearMarks = import.meta.env.DEV;

  async function onClearMark() {
    if (!deleteTarget || !sessionId) return;
    setClearing(true);
    try {
      await api(`/api/attendance/admin/${sessionId}/records/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`${deleteTarget.studentName}'s attendance was cleared`);
      setDeleteTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['att-status', sessionId] }),
        qc.invalidateQueries({ queryKey: ['att-admin'] }),
        qc.invalidateQueries({ queryKey: ['reports-overview'] }),
        qc.invalidateQueries({ queryKey: ['admin-dash'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not clear attendance');
    } finally {
      setClearing(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          onOpenChange(next);
          if (!next) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Present students</DialogTitle>
            <DialogDescription>
              {marks.length} marked in {sessionName}
            </DialogDescription>
          </DialogHeader>
          <PresentMarksList marks={marks} onDeleteMark={canClearMarks ? setDeleteTarget : undefined} />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="Clear this attendance mark?"
        description={
          deleteTarget ? (
            <>
              Remove <span className="font-medium">{deleteTarget.studentName}</span> from this session? They can scan
              again as if they never marked. Reports will no longer include this record. Dev only.
            </>
          ) : null
        }
        confirmLabel="Clear mark"
        variant="destructive"
        loading={clearing}
        onConfirm={() => void onClearMark()}
      />
    </>
  );
}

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
  const [marksOpen, setMarksOpen] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  const q = useQuery({
    queryKey: ['att-status', id],
    queryFn: () =>
      api<{ session: SessionInfo; recentMarks: RecentMark[] }>(`/api/attendance/admin/${id}/status`),
    refetchInterval: (query) => (query.state.data?.session.active ? 2000 : false),
  });

  const session = q.data?.session;
  useAttendanceMarkToasts(id, session?.name, q.data?.recentMarks);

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

  if (present) {
    return (
      <div className="hero-mesh fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden text-foreground">
        <header className="flex shrink-0 flex-col items-center px-4 pt-4 pb-3">
          <div className="flex flex-col items-center">
            <BrandMark variant="header" subtitle="PGDM Induction" className="md:flex-row md:gap-3" />
          </div>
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
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2">
          {qr ? (
            <img
              src={qr}
              alt="Attendance QR"
              className="max-h-full max-w-full origin-center rounded-2xl bg-white p-3 object-contain shadow-elevated"
              style={{ transform: `scale(${qrScale})` }}
            />
          ) : (
            <p className="text-center text-muted-foreground">Activate to display a live QR.</p>
          )}
        </div>
        <footer className="flex shrink-0 flex-col items-center gap-2 px-4 pt-2 pb-4">
          <p className="text-sm text-foreground md:text-base">Scan in the student portal to mark attendance</p>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> {session?.presentCount ?? 0} present
          </p>
          <QrZoomControls scale={qrScale} onChange={setQrScale} />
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
            className="w-full rounded-lg border bg-muted/30 p-4 text-center transition-colors hover:bg-muted/50"
            onClick={() => setMarksOpen(true)}
          >
            <p className="text-3xl font-bold tabular-nums">{session?.presentCount ?? 0}</p>
            <p className="text-sm text-muted-foreground">students present</p>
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
                ? 'Session is active. Activate again to display a fresh QR code.'
                : 'Activate to generate the attendance QR code.'}
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground">
            Students scan this code in the student app. The QR identifies this session's date, time window, title, and
            a one-time token.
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
            <Button variant="outline" disabled={!qr} onClick={() => setPresent(true)}>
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

          {!session?.active && qr ? (
            <p className="text-center text-xs text-muted-foreground">
              After a page refresh, re-activate to display the QR again. Present count is always loaded from the server.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <PresentMarksDialog
        open={marksOpen}
        onOpenChange={setMarksOpen}
        sessionId={id}
        sessionName={session?.name ?? 'this session'}
        marks={q.data?.recentMarks ?? []}
      />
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
