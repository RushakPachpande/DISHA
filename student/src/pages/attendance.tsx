import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Html5Qrcode } from 'html5-qrcode';
import { CheckCircle2, MapPin, QrCode, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageError } from '@/components/page-state';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { api, ApiError } from '@/lib/api';
import { formatDisplayTime } from '@/lib/format-datetime';

type GeoPosition = { latitude: number; longitude: number; accuracy: number };

type AttendanceContext = {
  status: 'unavailable' | 'upcoming' | 'pending' | 'present' | 'closed';
  canScan: boolean;
  message: string;
  session: { id: string; name: string; startsAt: string; endsAt: string; active: boolean } | null;
  record: { scannedAt: string } | null;
};

type FailureState = {
  title: string;
  message: string;
  canRetry: boolean;
};

function locationErrorMessage(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Location was blocked. Tap the lock icon in the address bar → Site settings → Location → Allow, then tap Allow location again.';
  }
  if (err.code === err.TIMEOUT) {
    return 'Location timed out. Move to an open area and try again.';
  }
  return 'Could not determine your location. Try again.';
}

const CAMERA_ATTEMPTS: MediaTrackConstraints[] = [
  { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: 'environment' },
  { facingMode: { ideal: 'user' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  { facingMode: 'user' },
];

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
}

function parseAttendanceQr(raw: string): AttendanceQrPayload | null {
  const parts = raw.trim().split('|');
  if (parts[0] !== 'PGDM1' || parts.length < 6) return null;
  const scheduledDate = parts[1] ?? '';
  const startTime = parts[2] ?? '';
  const endTime = parts[3] ?? '';
  const token = parts[4] ?? '';
  const name = parts.slice(5).join('|').trim();
  if (token.length < 8 || name.length < 2) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return null;
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return null;
  return { token, name, scheduledDate, startTime, endTime };
}

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera was blocked. Tap the lock icon in the address bar → Site settings → Camera → Allow, then tap Start camera again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is in use by another app. Close it and try again.';
  }
  if (name === 'SecurityError' || !navigator.mediaDevices?.getUserMedia) {
    return 'Camera needs HTTPS. Open the student app at the https:// Network URL (not http://).';
  }
  return err instanceof Error ? err.message : 'Could not start the camera.';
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
      case 'POOR_GPS_ACCURACY':
        return { title: 'Location too imprecise', message: err.message, canRetry: true };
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
  if (err instanceof Error) return { title: 'Attendance failed', message: err.message, canRetry: true };
  return { title: 'Attendance failed', message: 'Something went wrong. Please try again.', canRetry: true };
}

export function AttendancePage() {
  const [ctx, setCtx] = useState<AttendanceContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [location, setLocation] = useState<GeoPosition | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [validating, setValidating] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [failure, setFailure] = useState<FailureState | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const locationRef = useRef<GeoPosition | null>(null);
  const scanningRef = useRef(false);

  const insecure = typeof window !== 'undefined' && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia);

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

  function onAllowLocation() {
    if (!navigator.geolocation) {
      setLocationError('Geolocation is not supported on this device.');
      return;
    }
    setLocationBusy(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        locationRef.current = next;
        setLocation(next);
        setLocationBusy(false);
      },
      (err) => {
        setLocationBusy(false);
        setLocationError(locationErrorMessage(err));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  function onStartCamera() {
    if (scanningRef.current || !locationRef.current) return;
    if (insecure) {
      setCameraError('Camera needs HTTPS. Open the student app at the https:// Network URL (not http://).');
      return;
    }

    const el = document.getElementById('qr-reader');
    if (!el) {
      setCameraError('Scanner is not ready. Try again.');
      return;
    }

    scanningRef.current = true;
    setCameraError(null);
    setScanning(true);

    const onDecoded = (decoded: string) => {
      void stopScan();
      const payload = parseAttendanceQr(decoded.trim());
      if (!payload) {
        setFailure({
          title: 'Invalid QR code',
          message: 'This is not a valid attendance QR. Scan the code displayed for the current session.',
          canRetry: true,
        });
        return;
      }
      void submitMark(payload);
    };

    void (async () => {
      let lastError: unknown;
      for (const constraints of CAMERA_ATTEMPTS) {
        const scanner = new Html5Qrcode('qr-reader');
        scannerRef.current = scanner;
        try {
          await scanner.start(constraints, SCAN_CONFIG, onDecoded, () => undefined);
          return;
        } catch (err) {
          lastError = err;
          try {
            if (scanner.isScanning) await scanner.stop();
            scanner.clear();
          } catch {
            /* try next camera config */
          }
          scannerRef.current = null;
        }
      }
      scanningRef.current = false;
      setScanning(false);
      setCameraError(cameraErrorMessage(lastError));
    })();
  }

  async function submitMark(payload: AttendanceQrPayload) {
    const pos = locationRef.current;
    if (!pos) {
      setLocationError('Allow location before scanning.');
      return;
    }
    setValidating(true);
    try {
      await api('/api/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({
          token: payload.token,
          name: payload.name,
          scheduledDate: payload.scheduledDate,
          startTime: payload.startTime,
          endTime: payload.endTime,
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
        }),
      });
      toast.success('Attendance marked successfully.');
      await loadContext();
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'DUPLICATE_ATTENDANCE' || err.code === 'WINDOW_CLOSED' || err.code === 'INACTIVE')
      ) {
        await loadContext();
        return;
      }
      setFailure(failureFromError(err));
    } finally {
      setValidating(false);
    }
  }

  if (loadError) return <PageError message={loadError} />;
  if (!ctx) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <Spinner className="size-8" />
          <p className="text-sm text-muted-foreground">Loading attendance…</p>
        </CardContent>
      </Card>
    );
  }

  if (ctx.status === 'present') {
    const at = ctx.record?.scannedAt ? formatDisplayTime(ctx.record.scannedAt) : '';
    return (
      <Card className="mx-auto max-w-lg">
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
    );
  }

  if (ctx.status !== 'pending' || !ctx.canScan) {
    return (
      <Card className="mx-auto max-w-lg">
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
    );
  }

  if (validating) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <Spinner className="size-8" />
          <p className="text-sm text-muted-foreground">Verifying location and attendance…</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="mx-auto w-full max-w-3xl">
        <CardHeader>
          <CardTitle>Mark attendance</CardTitle>
          <CardDescription>{ctx.message}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {insecure ? (
            <Alert variant="destructive">
              <AlertTitle>HTTPS required</AlertTitle>
              <AlertDescription>
                Camera and location prompts only work on a secure origin. Open the student app at the{' '}
                <span className="font-mono">https://</span> Network URL (not http://), accept the certificate warning
                once, then return here.
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm">
              <MapPin className="size-4" />
              Location:{' '}
              <span className={location ? 'text-brand-green' : 'text-muted-foreground'}>
                {location ? 'Allowed' : 'Not granted'}
              </span>
            </p>
            {locationError ? <p className="text-sm text-destructive">{locationError}</p> : null}
            <Button size="lg" disabled={locationBusy || !!location} onClick={onAllowLocation}>
              {locationBusy ? <Spinner data-icon="inline-start" /> : <MapPin data-icon="inline-start" />}
              {location ? 'Location allowed' : locationBusy ? 'Waiting for location…' : 'Allow location'}
            </Button>
          </div>

          <div className="relative mx-auto w-full max-w-[min(70dvh,100%)] overflow-hidden rounded-xl border bg-tech-navy">
            <div id="qr-reader" className="aspect-square w-full max-h-[70dvh]" />
          </div>

          {cameraError ? <p className="text-sm text-destructive">{cameraError}</p> : null}

          <Button size="lg" variant="success" disabled={!location || scanning} onClick={onStartCamera}>
            {scanning ? <Spinner data-icon="inline-start" /> : <QrCode data-icon="inline-start" />}
            {scanning ? 'Scanning…' : 'Start camera'}
          </Button>
          <p className="text-xs text-muted-foreground">
            Hold the phone still and fill the box with the projected QR. Move closer if it does not lock.
          </p>
          <p className="text-xs text-muted-foreground">
            The browser will ask for location, then camera, when you tap each button. If a prompt does not appear, this
            origin was blocked earlier — reset Camera/Location in site settings.
          </p>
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
        onConfirm={() => setFailure(null)}
      />
    </>
  );
}
