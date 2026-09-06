import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Html5Qrcode } from 'html5-qrcode';
import { CheckCircle2, MapPin, QrCode, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { AttendancePermissionGate } from '@/components/attendance-permission-gate';
import { PageBack } from '@/components/page-back';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageError } from '@/components/page-state';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/hooks/use-auth';
import {
  classifyCameraError,
  enableAttendanceAccess,
  enableLocationAccess,
  probeAttendanceHardware,
  probeLocationOnly,
  rearCameraStartTargets,
  requestLocationFix,
  type GeoPosition,
  type HardwareProbe,
} from '@/lib/attendance-permissions';
import { formatDisplayTime } from '@/lib/format-datetime';
import { useSocketEvent, type AttendanceMarkedPayload } from '@/lib/socket';

type AttendanceContext = {
  status: 'unavailable' | 'upcoming' | 'pending' | 'present' | 'closed';
  canScan: boolean;
  message: string;
  markMode?: 'qr' | 'check_in' | null;
  session: {
    id: string;
    name: string;
    startsAt: string;
    endsAt: string;
    active: boolean;
    markMode?: 'qr' | 'check_in';
  } | null;
  record: { scannedAt: string } | null;
};

type FailureState = {
  title: string;
  message: string;
  canRetry: boolean;
};

function scanQrbox(viewfinderWidth: number, viewfinderHeight: number) {
  const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
  const size = Math.max(Math.min(Math.floor(minEdge * 0.85), 480), 200);
  return { width: size, height: size };
}

const SCAN_CONFIG = { fps: 15, qrbox: scanQrbox };

interface AttendanceQrPayload {
  token: string;
  name: string;
  scheduledDate: string;
  startTime: string;
  endTime: string;
  courseId: string;
}

function AttendanceFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div
      className={
        wide
          ? 'mx-auto flex w-full max-w-3xl flex-col gap-3'
          : 'mx-auto flex w-full max-w-lg flex-col gap-3'
      }
    >
      <PageBack fallbackTo="/" />
      {children}
    </div>
  );
}

function parseAttendanceQr(raw: string): AttendanceQrPayload | null {
  const parts = raw.trim().split('|');
  if (parts[0] !== 'DISHA1' || parts.length < 7) return null;
  const courseId = parts[1] ?? '';
  const scheduledDate = parts[2] ?? '';
  const startTime = parts[3] ?? '';
  const endTime = parts[4] ?? '';
  const token = parts[5] ?? '';
  const name = parts.slice(6).join('|').trim();
  if (!courseId || token.length < 8 || name.length < 2) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return null;
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return null;
  return { courseId, token, name, scheduledDate, startTime, endTime };
}

function failureFromError(err: unknown): FailureState {
  if (err instanceof ApiError) {
    const data = err.data as Record<string, unknown> | undefined;
    switch (err.code) {
      case 'OUTSIDE_GEOFENCE': {
        const distance = data?.distanceMeters as number | undefined;
        const radius = data?.radiusMeters as number | undefined;
        return {
          title: 'Outside attendance zone',
          message:
            distance != null && radius != null
              ? `${err.message} (${distance} m away; allowed ${radius} m)`
              : err.message,
          canRetry: true,
        };
      }
      case 'INVALID_QR':
        return { title: 'Invalid QR code', message: err.message, canRetry: true };
      case 'INACTIVE':
      case 'WINDOW_CLOSED':
      case 'NOT_TODAY':
        return { title: 'Session closed', message: err.message, canRetry: false };
      case 'DUPLICATE_ATTENDANCE':
        return { title: 'Already marked', message: err.message, canRetry: false };
      default:
        return { title: 'Attendance failed', message: err.message, canRetry: true };
    }
  }
  if (err instanceof Error)
    return { title: 'Attendance failed', message: err.message, canRetry: true };
  return {
    title: 'Attendance failed',
    message: 'Attendance could not be completed. Check your connection and try again.',
    canRetry: true,
  };
}

function cameraIssueProbe(
  issue: ReturnType<typeof classifyCameraError>,
  position?: GeoPosition,
): HardwareProbe {
  if (issue === 'permission-denied')
    return { kind: 'blocked', locationDenied: false, cameraDenied: true };
  if (issue === 'insecure') return { kind: 'insecure' };
  return { kind: 'camera', issue, position };
}

export function AttendancePage() {
  const { user } = useAuth();
  const [ctx, setCtx] = useState<AttendanceContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [probe, setProbe] = useState<HardwareProbe | null>(null);
  const [checking, setChecking] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [validating, setValidating] = useState(false);
  const [failure, setFailure] = useState<FailureState | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const locationRef = useRef<GeoPosition | null>(null);
  const cameraIdRef = useRef<string | null>(null);
  const scanningRef = useRef(false);
  const shouldAutoStartRef = useRef(true);
  const gateOpenRef = useRef(false);
  const markingRef = useRef(false);
  const startCameraRef = useRef<() => Promise<void>>(async () => undefined);

  const canScan = ctx?.status === 'pending' && ctx.canScan;
  const isCheckIn = ctx?.markMode === 'check_in' || ctx?.session?.markMode === 'check_in';
  const hardwareReady = probe?.kind === 'ready';
  gateOpenRef.current = Boolean(canScan && probe && probe.kind !== 'ready');

  const loadContext = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await api<AttendanceContext>('/api/attendance/context');
      setCtx(data);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load attendance.');
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  useSocketEvent(
    'attendance:session:changed',
    useCallback(() => {
      void loadContext();
    }, [loadContext]),
  );

  useSocketEvent(
    'attendance:marked',
    useCallback(
      (payload: AttendanceMarkedPayload) => {
        if (payload.studentId === user?.id) {
          toast.success('Attendance marked successfully.');
          void loadContext();
        }
      },
      [loadContext, user?.id],
    ),
  );

  useSocketEvent(
    'invalidate',
    useCallback(
      (payload) => {
        if (payload.tags.includes('attendance')) void loadContext();
      },
      [loadContext],
    ),
  );

  const applyProbe = useCallback((result: HardwareProbe) => {
    setProbe(result);
    if (result.kind !== 'ready') return;
    locationRef.current = result.position;
    cameraIdRef.current = result.cameraId;
  }, []);

  const submitCheckIn = useCallback(async () => {
    if (markingRef.current) return;
    markingRef.current = true;
    setValidating(true);
    try {
      const loc = await requestLocationFix();
      if (loc.status !== 'granted') {
        markingRef.current = false;
        if (loc.status === 'permission-denied') {
          applyProbe({ kind: 'blocked', locationDenied: true, cameraDenied: false });
        } else {
          applyProbe({ kind: 'location', issue: loc.status });
        }
        return;
      }
      locationRef.current = loc.position;
      await api('/api/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({
          latitude: loc.position.latitude,
          longitude: loc.position.longitude,
          accuracy: loc.position.accuracy,
        }),
      });
      toast.success('Attendance marked successfully.');
      await loadContext();
    } catch (err) {
      markingRef.current = false;
      if (
        err instanceof ApiError &&
        (err.code === 'DUPLICATE_ATTENDANCE' ||
          err.code === 'WINDOW_CLOSED' ||
          err.code === 'INACTIVE')
      ) {
        await loadContext();
        return;
      }
      setFailure(failureFromError(err));
    } finally {
      setValidating(false);
    }
  }, [applyProbe, loadContext]);

  const proceedWithAction = useCallback(async () => {
    if (isCheckIn) {
      await submitCheckIn();
    } else {
      shouldAutoStartRef.current = true;
    }
  }, [isCheckIn, submitCheckIn]);

  const runSilentCheck = useCallback(
    async (shouldProceed: boolean) => {
      setChecking(true);
      try {
        const result = await (isCheckIn ? probeLocationOnly() : probeAttendanceHardware());
        applyProbe(result);
        if (result.kind === 'ready' && shouldProceed) {
          await proceedWithAction();
        }
      } catch {
        applyProbe({ kind: 'needs-prompt' });
      } finally {
        setChecking(false);
      }
    },
    [applyProbe, isCheckIn, proceedWithAction],
  );

  const stopScan = useCallback(async () => {
    scanningRef.current = false;
    setScanning(false);
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      if (scanner.isScanning) await scanner.stop();
      scanner.clear();
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    return () => {
      void stopScan();
    };
  }, [stopScan]);

  const submitMark = useCallback(
    async (payload: AttendanceQrPayload) => {
      const studentCourseId = user && 'courseId' in user ? user.courseId : null;
      if (studentCourseId && payload.courseId !== studentCourseId) {
        markingRef.current = false;
        setFailure({
          title: 'Wrong course QR',
          message:
            'This attendance QR belongs to another course. Scan the QR shown for your course session.',
          canRetry: true,
        });
        return;
      }
      setValidating(true);
      try {
        const loc = await requestLocationFix();
        if (loc.status !== 'granted') {
          markingRef.current = false;
          if (loc.status === 'permission-denied') {
            applyProbe({ kind: 'blocked', locationDenied: true, cameraDenied: false });
          } else {
            applyProbe({ kind: 'location', issue: loc.status });
          }
          return;
        }
        locationRef.current = loc.position;
        await api('/api/attendance/mark', {
          method: 'POST',
          body: JSON.stringify({
            token: payload.token,
            name: payload.name,
            scheduledDate: payload.scheduledDate,
            startTime: payload.startTime,
            endTime: payload.endTime,
            latitude: loc.position.latitude,
            longitude: loc.position.longitude,
            accuracy: loc.position.accuracy,
          }),
        });
        toast.success('Attendance marked successfully.');
        await loadContext();
      } catch (err) {
        markingRef.current = false;
        if (
          err instanceof ApiError &&
          (err.code === 'DUPLICATE_ATTENDANCE' ||
            err.code === 'WINDOW_CLOSED' ||
            err.code === 'INACTIVE')
        ) {
          await loadContext();
          return;
        }
        setFailure(failureFromError(err));
      } finally {
        setValidating(false);
      }
    },
    [applyProbe, loadContext, user],
  );

  const startCamera = useCallback(async () => {
    if (scanningRef.current) return;
    if (!document.getElementById('qr-reader')) return;

    scanningRef.current = true;
    setScanning(true);

    const onDecoded = (decoded: string) => {
      if (markingRef.current) return;
      markingRef.current = true;
      shouldAutoStartRef.current = false;
      void (async () => {
        await stopScan();
        const payload = parseAttendanceQr(decoded.trim());
        if (!payload) {
          markingRef.current = false;
          setFailure({
            title: 'Invalid QR code',
            message:
              'This is not a valid attendance QR. Scan the code displayed for the current session.',
            canRetry: true,
          });
          return;
        }
        await submitMark(payload);
      })();
    };

    const targets = await rearCameraStartTargets(cameraIdRef.current);
    let lastError: unknown;
    for (const target of targets) {
      const scanner = new Html5Qrcode('qr-reader');
      scannerRef.current = scanner;
      try {
        await scanner.start(target, SCAN_CONFIG, onDecoded, () => undefined);
        return;
      } catch (err) {
        lastError = err;
        try {
          if (scanner.isScanning) await scanner.stop();
          scanner.clear();
        } catch {
          /* try next rear-camera config */
        }
        scannerRef.current = null;
      }
    }

    scanningRef.current = false;
    setScanning(false);
    applyProbe(cameraIssueProbe(classifyCameraError(lastError), locationRef.current ?? undefined));
  }, [applyProbe, stopScan, submitMark]);

  startCameraRef.current = startCamera;

  useEffect(() => {
    if (isCheckIn) return;
    if (probe?.kind !== 'ready' || !shouldAutoStartRef.current) return;
    const timer = window.setTimeout(() => {
      void startCameraRef.current();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [probe, isCheckIn]);

  useEffect(() => {
    let timer = 0;
    function onResume() {
      if (document.visibilityState === 'hidden') return;
      if (!gateOpenRef.current || checking || enabling) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void runSilentCheck(true), 300);
    }
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [checking, enabling, runSilentCheck]);

  async function onEnableAccess() {
    shouldAutoStartRef.current = !isCheckIn;
    setEnabling(true);
    try {
      const result = await (isCheckIn ? enableLocationAccess() : enableAttendanceAccess());
      applyProbe(result);
      if (result.kind === 'ready') {
        await proceedWithAction();
      }
    } catch {
      applyProbe({ kind: 'needs-prompt' });
    } finally {
      setEnabling(false);
    }
  }

  function onRetryHardware() {
    shouldAutoStartRef.current = !isCheckIn;
    void runSilentCheck(true);
  }

  function onFailureRetry() {
    setFailure(null);
    markingRef.current = false;
    shouldAutoStartRef.current = !isCheckIn;
    if (isCheckIn) {
      if (hardwareReady) {
        void submitCheckIn();
        return;
      }
      void runSilentCheck(true);
      return;
    }
    if (hardwareReady) {
      void startCameraRef.current();
      return;
    }
    void runSilentCheck(true);
  }

  if (loadError) {
    return (
      <AttendanceFrame>
        <PageError message={loadError} />
      </AttendanceFrame>
    );
  }
  if (!ctx) {
    return (
      <AttendanceFrame>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Spinner className="size-8" />
            <p className="text-sm text-muted-foreground">Loading attendance…</p>
          </CardContent>
        </Card>
      </AttendanceFrame>
    );
  }

  if (ctx.status === 'present') {
    const at = ctx.record?.scannedAt ? formatDisplayTime(ctx.record.scannedAt) : '';
    return (
      <AttendanceFrame>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 pt-8 text-center">
            <CheckCircle2 className="scale-in size-14 text-brand-green" />
            <h1 className="font-display text-2xl font-bold">Attendance marked</h1>
            <p className="text-sm text-muted-foreground">{ctx.message}</p>
            {at ? <p className="text-xs text-muted-foreground">Marked at {at}</p> : null}
            <Button variant="outline" asChild>
              <Link to="/">Back to home</Link>
            </Button>
          </CardContent>
        </Card>
      </AttendanceFrame>
    );
  }

  if (ctx.status !== 'pending' || !ctx.canScan) {
    return (
      <AttendanceFrame>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert /> {ctx.session?.name ?? 'Attendance'}
            </CardTitle>
            <CardDescription>{ctx.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" asChild>
              <Link to="/">Back to home</Link>
            </Button>
          </CardContent>
        </Card>
      </AttendanceFrame>
    );
  }

  if (validating) {
    return (
      <AttendanceFrame>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Spinner className="size-8" />
            <p className="text-sm text-muted-foreground">Verifying location and attendance…</p>
          </CardContent>
        </Card>
      </AttendanceFrame>
    );
  }

  return (
    <AttendanceFrame wide>
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Mark attendance</CardTitle>
          <CardDescription>{ctx.message}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!hardwareReady ? (
            probe === null && !checking && !enabling ? (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  {isCheckIn
                    ? 'Tap below to verify your location and mark attendance.'
                    : 'Tap below to allow camera and location, then scan the QR code on the screen.'}
                </p>
                <Button size="lg" variant="success" onClick={() => void runSilentCheck(true)}>
                  {isCheckIn ? (
                    <MapPin data-icon="inline-start" />
                  ) : (
                    <QrCode data-icon="inline-start" />
                  )}
                  {isCheckIn ? 'Check in' : 'Scan QR code'}
                </Button>
              </div>
            ) : (
              <AttendancePermissionGate
                probe={probe}
                checking={checking}
                enabling={enabling}
                locationOnly={isCheckIn}
                onEnableAccess={() => void onEnableAccess()}
                onRetry={onRetryHardware}
              />
            )
          ) : null}

          {isCheckIn && hardwareReady ? (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Stay inside the campus geofence, then check in. No QR scan is required for this
                session.
              </p>
              <Button
                size="lg"
                variant="success"
                disabled={validating}
                onClick={() => void submitCheckIn()}
              >
                {validating ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <MapPin data-icon="inline-start" />
                )}
                {validating ? 'Checking in…' : 'Check in'}
              </Button>
            </div>
          ) : null}

          {!isCheckIn && probe?.kind === 'ready' && probe.usedFront ? (
            <Alert variant="warning">
              <AlertTitle>Front camera in use</AlertTitle>
              <AlertDescription>
                This phone has no rear camera available. Hold the QR in front of you to scan.
              </AlertDescription>
            </Alert>
          ) : null}

          {!isCheckIn ? (
            <div className={hardwareReady ? 'flex flex-col gap-4' : 'hidden'}>
              <div className="relative mx-auto w-full max-w-[min(70dvh,100%)] overflow-hidden rounded-xl border bg-tech-navy">
                <div id="qr-reader" className="aspect-square w-full max-h-[70dvh]" />
              </div>
              <Button
                size="lg"
                variant="success"
                disabled={scanning}
                onClick={() => void startCamera()}
              >
                {scanning ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <QrCode data-icon="inline-start" />
                )}
                {scanning ? 'Scanning…' : 'Start camera'}
              </Button>
              <p className="text-xs text-muted-foreground">
                Hold the phone still and fill the box with the projected QR. Move closer if it does
                not lock.
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={failure != null}
        onOpenChange={(open) => {
          if (!open) setFailure(null);
        }}
        title={failure?.title ?? 'Attendance failed'}
        description={failure?.message ?? ''}
        confirmLabel={failure?.canRetry ? 'Try again' : 'OK'}
        cancelLabel={failure?.canRetry ? 'Cancel' : undefined}
        variant="warning"
        onConfirm={onFailureRetry}
      />
    </AttendanceFrame>
  );
}
